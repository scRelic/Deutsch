import Dexie, { type Table, type Transaction } from 'dexie'
import { shallowRef } from 'vue'
import { prepareWord, wordKeyPrefix, type Word, type WordFields } from './data'
import { starterWords } from './seed'
import { buildQueue, emptyCounts, gradeReview, localDay, type DailyActivity, type Rating, type Review, type Session, type StudyFilters } from './spacedRepetition'
import type { TrainingResult, TrainingSession } from './training'
import { packEntries } from './wordPacks'
import type { PackLevel } from './wordPackSchema'
import { enqueue, initializeSync, wordChange } from './syncLocal'
import { operationId, type Operation, type ServerRecord, type SyncState } from './syncTypes'
import { goalFields, type LearningGoals } from './learningGoals'

export class DeutschDatabase extends Dexie {
  reviews!: Table<Review, number>
  words!: Table<Word, number, Omit<Word, 'id'> & { id?: number }>
  sessions!: Table<Session, 'active'>
  activity!: Table<DailyActivity, string>
  studySettings!: Table<{ id: 'newLimit'; value: number }, 'newLimit'>
  trainingSessions!: Table<TrainingSession, 'active'>
  trainingHistory!: Table<TrainingResult, string>
  outbox!: Table<Operation, number>
  syncRecords!: Table<ServerRecord, string>
  syncState!: Table<SyncState, 'state'>
  syncConflicts!: Table<Operation, string>
  installedPacks!: Table<{ id: PackLevel }, PackLevel>
  dailyGoals!: Table<{ id: 'daily'; value: LearningGoals }, 'daily'>

  constructor(name: string) {
    super(name)
    this.version(1).stores({ reviews: 'id' })
    this.version(2).stores({ words: '++id,&key' }).upgrade(seed)
    this.version(3).stores({ reviews: 'id,nextAt', sessions: 'id', activity: 'day', studySettings: 'id' }).upgrade(migrateReviews)
    this.version(4).stores({ trainingSessions: 'id', trainingHistory: 'token,finishedAt' })
    this.version(5).stores({ words: '++id,&key,&packId' })
    this.version(6).stores({
      words: '++id,&key,&packId,&syncId',
      outbox: '++seq,&opId,key', syncRecords: 'key', syncState: 'id', syncConflicts: 'opId', installedPacks: 'id',
    }).upgrade((transaction) => initializeSync(transaction, false))
    this.version(7).stores({ dailyGoals: 'id' })
    this.on('populate', async (transaction) => {
      await seed(transaction)
      await initializeSync(transaction, true)
    })
  }
}

async function migrateReviews(transaction: Transaction) {
  const reviews = transaction.table<{ id: number; reviewedOn: string }, number>('reviews')
  const activity = new Map<string, DailyActivity>()
  for (const { id, reviewedOn } of await reviews.toArray()) {
    const timestamp = new Date(`${reviewedOn}T00:00:00`).getTime()
    const lastAt = Number.isFinite(timestamp) ? timestamp : Date.now()
    await transaction.table<Review>('reviews').put({ id, stage: -1, nextAt: lastAt, lastAt, errors: 0, successes: 1 })
    const day = localDay(lastAt)
    const entry = activity.get(day) ?? { day, introduced: 0, answers: 0 }
    entry.answers++
    entry.introduced++
    activity.set(day, entry)
  }
  await transaction.table('activity').bulkPut([...activity.values()])
}

function seed(transaction: Transaction) {
  return transaction.table('words').bulkAdd(starterWords())
}

export const guestDatabase = new DeutschDatabase('deutsch')
const databases = new Map([[guestDatabase.name, guestDatabase]])
export const localDatabase = shallowRef(guestDatabase)
export const getDatabase = () => localDatabase.value

export function selectLocalAccount(userId?: string) {
  const name = userId ? `deutsch-account-${encodeURIComponent(userId)}` : guestDatabase.name
  if (localDatabase.value.name === name) return
  // In-flight operations keep the database they started on.
  const database = databases.get(name) ?? new DeutschDatabase(name)
  databases.set(name, database)
  localDatabase.value = database
}
export const defaultNewLimit = 5

export async function saveLearningGoals(value: LearningGoals) {
  if (goalFields.some(({ key, max }) => !Number.isInteger(value[key]) || value[key] < 0 || value[key] > max)) {
    throw new Error('Вкажіть ціле число в межах кожної цілі.')
  }
  const db = getDatabase()
  await db.transaction('rw', [db.dailyGoals, db.outbox, db.syncRecords], async () => {
    await db.dailyGoals.put({ id: 'daily', value })
    await enqueue(db, { kind: 'goals', id: 'daily', value })
  })
}

export async function setNewLimit(value: number) {
  const db = getDatabase()
  if (!Number.isInteger(value) || value < 0 || value > 100) throw new Error('Введіть ціле число від 0 до 100.')
  await db.transaction('rw', [db.studySettings, db.outbox, db.syncRecords], async () => {
    await db.studySettings.put({ id: 'newLimit', value })
    await enqueue(db, { kind: 'limit', id: 'newLimit', value: { value } })
  })
}

export function scheduleWord(id: number, nextAt: number) {
  const db = getDatabase()
  if (!Number.isSafeInteger(nextAt) || nextAt < 0) throw new Error('Вкажіть дійсну дату й час.')
  return db.transaction('rw', [db.words, db.reviews, db.outbox, db.syncRecords], async () => {
    const word = await db.words.get(id)
    if (!word?.syncId) throw new Error('Це слово вже видалено.')
    const current = await db.reviews.get(id)
    await db.reviews.put({ id, stage: -1, lastAt: null, errors: 0, successes: 0, ...current, nextAt })
    await enqueue(db, { kind: 'schedule', id: word.syncId, value: { nextAt } })
  })
}

export function startSession(filters: StudyFilters) {
  const db = getDatabase()
  return db.transaction('rw', [db.words, db.reviews, db.sessions, db.activity, db.studySettings], async () => {
    const current = await db.sessions.get('active')
    if (current?.pending.length) return
    const now = Date.now()
    const reviews = new Map((await db.reviews.toArray()).map((review) => [review.id, review]))
    const limit = (await db.studySettings.get('newLimit'))?.value ?? defaultNewLimit
    const introduced = (await db.activity.get(localDay(now)))?.introduced ?? 0
    const queue = buildQueue(await db.words.toArray(), reviews, now, limit - introduced, filters)
    const pending = [...queue.overdue, ...queue.dueToday, ...queue.fresh].map(({ id }) => id)
    if (!pending.length) return
    const token = globalThis.crypto.randomUUID?.() ?? Array.from(crypto.getRandomValues(new Uint32Array(4))).join('-')
    await db.sessions.put({ id: 'active', token, revision: 0, filters: { ...filters }, pending, answered: [], counts: emptyCounts() })
  })
}

export function saveAnswer(token: string, revision: number, id: number, rating: Rating) {
  const db = getDatabase()
  return db.transaction('rw', [db.words, db.reviews, db.sessions, db.activity, db.studySettings, db.outbox, db.syncRecords], async () => {
    const session = await db.sessions.get('active')
    if (!session || session.token !== token || session.revision !== revision || !session.pending.includes(id)) return
    const now = Date.now()
    const word = await db.words.get(id)
    const previous = await db.reviews.get(id)
    if (!word?.syncId || (previous && previous.nextAt > now)) return
    const day = localDay(now)
    const activity = await db.activity.get(day) ?? { day, introduced: 0, answers: 0 }
    if (previous?.lastAt == null) {
      const limit = (await db.studySettings.get('newLimit'))?.value ?? defaultNewLimit
      if (activity.introduced >= limit) return
      activity.introduced++
    }
    activity.answers++
    await db.activity.put(activity)
    await db.reviews.put(gradeReview(id, previous, rating, now, db !== guestDatabase))
    await enqueue(db, { kind: 'review', id: operationId(), value: { wordId: word.syncId, rating, at: now } })
    session.counts[rating]++
    if (!session.answered.includes(id)) session.answered.push(id)
    session.pending = session.pending.filter((wordId) => wordId !== id)
    if (rating === 'again') session.pending.push(id)
    session.revision++
    await db.sessions.put(session)
  })
}

export function finishSession(token: string) {
  const db = getDatabase()
  return db.transaction('rw', db.sessions, async () => {
    const session = await db.sessions.get('active')
    if (session?.token !== token) return
    await db.sessions.put({ ...session, pending: [], revision: session.revision + 1 })
  })
}

async function hasDuplicate(db: DeutschDatabase, word: Omit<Word, 'id'>, id?: number) {
  // Distinct noun articles can distinguish homonyms. A missing article matches any.
  const matches = await db.words.where('key').startsWith(wordKeyPrefix(word)).toArray()
  return matches.some((match) => match.id !== id
    && (match.key === word.key || !match.article || !word.article))
}

export async function saveWord(fields: WordFields, id?: number) {
  const db = getDatabase()
  try {
    await db.transaction('rw', [db.words, db.outbox, db.syncRecords], async () => {
      const current = id === undefined ? undefined : await db.words.get(id)
      if (id !== undefined && !current) throw new Error('Це слово вже видалено.')
      const word = prepareWord(fields, current?.createdAt)
      if (await hasDuplicate(db, word, id)) throw new Error('Таке слово вже є у словнику.')
      const portable = { ...word, packId: current?.packId, sourceUrl: current?.sourceUrl, syncId: current?.syncId ?? operationId() }
      const localId = id ?? await db.words.add(portable)
      if (id !== undefined) await db.words.put({ ...portable, id })
      await enqueue(db, wordChange({ ...portable, id: localId }))
    })
  } catch (error) {
    if (error instanceof Dexie.ConstraintError) throw new Error('Таке слово вже є у словнику.')
    throw error
  }
}

export function deleteWord(id: number) {
  const db = getDatabase()
  return db.transaction('rw', [db.words, db.reviews, db.sessions, db.outbox, db.syncRecords], async () => {
    const word = await db.words.get(id)
    if (!word?.syncId) return
    await db.words.delete(id)
    await enqueue(db, { kind: 'word', id: word.syncId, value: null })
    await db.reviews.delete(id)
    const session = await db.sessions.get('active')
    if (session?.pending.includes(id)) {
      session.pending = session.pending.filter((wordId) => wordId !== id)
      session.revision++
      await db.sessions.put(session)
    }
  })
}

export function importWords(words: Omit<Word, 'id'>[], db = getDatabase()) {
  return db.transaction('rw', [db.words, db.outbox, db.syncRecords], async () => {
    let added = 0
    for (const word of words) {
      if (await hasDuplicate(db, word)) continue
      const portable = { ...word, syncId: operationId() }
      const id = await db.words.add(portable)
      await enqueue(db, wordChange({ ...portable, id }))
      added++
    }
    return { added, skipped: words.length - added }
  })
}

export function installPack(level: PackLevel) {
  const db = getDatabase()
  const entries = packEntries(level)
  return db.transaction('rw', [db.words, db.outbox, db.syncRecords, db.installedPacks], async () => {
    let added = 0
    const createdAt = new Date().toISOString()
    for (const { id, word } of entries) {
      if (await db.words.where('packId').equals(id).first() || await hasDuplicate(db, { ...word, createdAt })) continue
      const syncId = `pack-${id}`
      if ((await db.syncRecords.get(`word:${syncId}`))?.value === null) continue
      if ((await db.outbox.where('key').equals(`word:${syncId}`).last())?.value === null) continue
      const portable = { ...word, createdAt, packId: id, syncId }
      const localId = await db.words.add(portable)
      await enqueue(db, wordChange({ ...portable, id: localId }))
      added++
    }
    if (!await db.installedPacks.get(level)) {
      await db.installedPacks.put({ id: level })
      await enqueue(db, { kind: 'pack', id: level, value: {} })
    }
    return { added, skipped: entries.length - added }
  })
}
