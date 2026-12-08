import type { Transaction } from 'dexie'
import { prepareWord, type Word } from './data'
import type { DeutschDatabase } from './database'
import { gradeReview, localDay, type DailyActivity, type Review } from './spacedRepetition'
import { initialSyncState, operationId, recordKey, type Change, type Operation, type Receipt, type ServerRecord, type SyncState } from './syncTypes'

export function wordChange(word: Word, initial = false): Change {
  const { id: _local, key: _key, syncId, ...value } = word
  if (!syncId) throw new Error('Відсутній ідентифікатор слова.')
  return { kind: 'word', id: syncId, value, initial }
}

export async function initializeSync(tx: Transaction, fresh: boolean) {
  const words = tx.table<Word, number>('words')
  const outbox = tx.table<Operation, number>('outbox')
  const allWords = await words.toArray()
  const byId = new Map<number, string>()
  const changes: Change[] = []
  for (const word of allWords) {
    word.syncId = word.packId ? `pack-${word.packId}` : word.id <= 30 ? `seed-${word.id}` : operationId()
    byId.set(word.id, word.syncId)
    changes.push(wordChange(word, fresh))
  }
  await words.bulkPut(allWords)
  // The original database always populated seed IDs 1–30.
  if (!fresh) for (let id = 1; id <= 30; id++) {
    if (!byId.has(id)) changes.push({ kind: 'word', id: `seed-${id}`, value: null })
  }
  for (const { id, ...baseline } of await tx.table<Review>('reviews').toArray()) {
    const wordId = byId.get(id)
    if (wordId) changes.push({ kind: 'review', id: operationId(), value: { wordId, baseline, at: baseline.lastAt ?? 0 } })
  }
  for (const value of await tx.table<DailyActivity>('activity').toArray()) changes.push({ kind: 'activity', id: operationId(), value })
  for (const value of await tx.table<Extract<Change, { kind: 'training' }>['value']>('trainingHistory').toArray()) {
    changes.push({ kind: 'training', id: value.token, value })
  }
  const limit = await tx.table<{ id: string; value: number }, string>('studySettings').get('newLimit')
  if (limit) changes.push({ kind: 'limit', id: 'newLimit', value: { value: limit.value } })
  for (const level of ['A1', 'A2', 'B1'] as const) {
    if (allWords.some((word) => word.packId && word.level === level)) {
      changes.push({ kind: 'pack', id: level, value: {} })
      await tx.table('installedPacks').put({ id: level })
    }
  }
  await outbox.bulkAdd(changes.map((change) => ({ ...change, key: recordKey(change), opId: operationId(), baseVersion: 0 })))
}

// Called inside the same transaction as the local domain write.
export async function enqueue(db: DeutschDatabase, change: Change) {
  const key = recordKey(change)
  const previous = await db.outbox.where('key').equals(key).last()
  const baseVersion = (await db.syncRecords.get(key))?.version ?? 0
  await db.outbox.add({ ...change, key, opId: operationId(), baseVersion, parent: previous?.opId })
}

export function overlay(records: ServerRecord[], pending: Operation[]) {
  const changes = new Map<string, Change>()
  for (const record of records.sort((a, b) => a.version - b.version)) changes.set(record.key, record)
  for (const operation of pending) {
    if (operation.kind === 'word' && operation.initial && changes.has(operation.key)) continue
    // Keep an optimistic edit separate from a known tombstone until its receipt arrives.
    if (operation.kind === 'word' && changes.get(operation.key)?.value === null) continue
    changes.delete(operation.key)
    changes.set(operation.key, operation)
  }
  return [...changes.values()]
}

function combineReview(id: number, previous: Review | undefined, event: Extract<Change, { kind: 'review' }>['value']) {
  if ('rating' in event) return gradeReview(id, previous, event.rating, Math.max(event.at, previous?.lastAt ?? 0), true)
  const { baseline } = event
  const latest = (baseline.lastAt ?? -1) >= (previous?.lastAt ?? -1) ? baseline : previous!
  return {
    ...latest, id, errors: (previous?.errors ?? 0) + baseline.errors,
    successes: (previous?.successes ?? 0) + baseline.successes,
  }
}

async function materialize(db: DeutschDatabase) {
  const changes = overlay(await db.syncRecords.toArray(), await db.outbox.toArray())
  const existing = await db.words.toArray()
  const existingIds = new Map(existing.map(({ syncId, id }) => [syncId, id]))
  const aliases = new Map<string, number>()
  const byKey = new Map<string, number>()
  const wordChanges = changes.filter((change) => change.kind === 'word').sort((a, b) => {
    const rank = (id: string) => id.startsWith('seed-') ? 0 : id.startsWith('pack-') ? 1 : 2
    return rank(a.id) - rank(b.id) || a.id.localeCompare(b.id)
  })

  // Keep the numeric IDs already in use by sessions and cards. Resolve equal lexemes deterministically.
  const desired = wordChanges.flatMap(({ id, value }) => {
    if (!value) return []
    return [{ ...prepareWord(value, value.createdAt), syncId: id, packId: value.packId, sourceUrl: value.sourceUrl }]
  })
  const seen = new Set<string>()
  const packs = new Set<string>()
  const winners = desired.filter(({ key, packId }) => {
    if (seen.has(key) || (packId && packs.has(packId))) return false
    seen.add(key)
    if (packId) packs.add(packId)
    return true
  })
  const existingById = new Map(existing.map((word) => [word.syncId, word]))
  const needsWrite = (word: (typeof winners)[number]) => {
    const before = existingById.get(word.syncId)
    return !before || JSON.stringify(prepareWord(before, before.createdAt)) !== JSON.stringify(prepareWord(word, word.createdAt))
      || before.packId !== word.packId || before.sourceUrl !== word.sourceUrl
  }
  const winnerIds = new Set(winners.map(({ syncId }) => syncId))
  const changedIds = new Set(winners.filter(needsWrite).map(({ syncId }) => syncId))
  await db.words.bulkDelete(existing.filter(({ syncId }) => !winnerIds.has(syncId ?? '') || changedIds.has(syncId ?? '')).map(({ id }) => id))
  for (const word of winners) {
    let id = existingIds.get(word.syncId)
    if (id === undefined) id = await db.words.add(word)
    else if (changedIds.has(word.syncId)) await db.words.put({ ...word, id })
    byKey.set(word.key, id)
  }
  for (const word of desired) {
    const id = byKey.get(word.key)
    if (id !== undefined) aliases.set(word.syncId, id)
  }
  const session = await db.sessions.get('active')
  if (session?.pending.length) {
    const remaining = new Set(aliases.values())
    const pending = session.pending.filter((id) => remaining.has(id))
    if (pending.length !== session.pending.length) {
      await db.sessions.put({ ...session, pending, revision: session.revision + 1 })
    }
  }

  const reviews = new Map<number, Review>()
  const activity = new Map<string, DailyActivity>()
  const days = new Set<string>()
  for (const change of changes) {
    if (change.kind === 'limit') await db.studySettings.put({ id: 'newLimit', value: change.value.value })
    if (change.kind === 'goals') await db.dailyGoals.put({ id: 'daily', value: change.value })
    if (change.kind === 'pack') await db.installedPacks.put({ id: change.id })
    if (change.kind === 'training') await db.trainingHistory.put(change.value)
    if (change.kind === 'activity') {
      const { day, answers, introduced } = change.value
      const previous = activity.get(day) ?? { day, answers: 0, introduced: 0 }
      activity.set(day, { day, answers: previous.answers + answers, introduced: previous.introduced + introduced })
    }
    if (change.kind === 'review') {
      const id = aliases.get(change.value.wordId)
      const old = id === undefined ? undefined : reviews.get(id)
      if ('rating' in change.value) {
        const day = localDay(change.value.at)
        const value = activity.get(day) ?? { day, answers: 0, introduced: 0 }
        value.answers++
        // Also count answers on deleted words, whose history remains in the log.
        const identity = id === undefined ? change.value.wordId : String(id)
        if (!days.has(identity) && old?.lastAt == null) value.introduced++
        days.add(identity)
        activity.set(day, value)
      } else if (change.value.baseline.lastAt != null) {
        days.add(id === undefined ? change.value.wordId : String(id))
      }
      if (id !== undefined) reviews.set(id, combineReview(id, old, change.value))
    }
    if (change.kind === 'schedule') {
      const id = aliases.get(change.id)
      if (id !== undefined) {
        const previous = reviews.get(id) ?? { id, stage: -1, lastAt: null, errors: 0, successes: 0 }
        reviews.set(id, { ...previous, nextAt: change.value.nextAt })
      }
    }
  }
  await db.reviews.clear()
  await db.reviews.bulkPut([...reviews.values()])
  await db.activity.clear()
  await db.activity.bulkPut([...activity.values()])
}

export async function recordExchange(db: DeutschDatabase, records: ServerRecord[], receipts: Receipt[] = [], cursor?: number, completed = false) {
  await db.transaction('rw', [
    db.syncRecords, db.outbox, db.syncState, db.syncConflicts, db.words, db.reviews, db.activity,
    db.trainingHistory, db.studySettings, db.installedPacks, db.sessions, db.dailyGoals,
  ], async () => {
    let changed = false
    for (const record of [...records, ...receipts.map((receipt) => receipt.record)]) {
      const previous = await db.syncRecords.get(record.key)
      if (previous && previous.version >= record.version) continue
      await db.syncRecords.put(record)
      changed ||= record.kind !== 'learningTime'
    }
    for (const receipt of receipts) {
      const operation = await db.outbox.where('opId').equals(receipt.opId).first()
      if (operation?.seq === undefined) continue
      if (receipt.outcome === 'conflict') await db.syncConflicts.put(operation)
      await db.outbox.delete(operation.seq)
      changed ||= operation.kind !== 'learningTime'
    }
    if (changed) await materialize(db)
    const state = await db.syncState.get('state') ?? initialSyncState
    await db.syncState.put({
      ...state, cursor: Math.max(state.cursor, cursor ?? 0), ...(completed ? { lastSuccess: Date.now() } : {}),
    })
  })
}

export async function decideGuestImport(db: DeutschDatabase, guest: DeutschDatabase, importData: boolean) {
  const changes = importData ? overlay([], await guest.outbox.toArray()) : []
  await db.transaction('rw', [
    db.syncState, db.syncRecords, db.outbox, db.words, db.reviews, db.activity,
    db.trainingHistory, db.studySettings, db.installedPacks, db.sessions, db.dailyGoals,
  ], async () => {
    const state: SyncState = await db.syncState.get('state') ?? initialSyncState
    if (state.guestDecision) return
    if (importData) {
      const existing = overlay(await db.syncRecords.toArray(), await db.outbox.toArray())
      const keys = new Map(existing.map((change) => [recordKey(change), change]))
      for (const change of changes) {
        if (change.kind === 'word') {
          if (!change.value) continue
          const own = keys.get(recordKey(change))
          if (own && !(own.kind === 'word' && own.initial)) continue
          await enqueue(db, { kind: 'word', id: change.id, value: change.value, initial: !own })
        } else if (!keys.has(recordKey(change))) {
          const { kind, id, value } = change
          // Strip guest operation metadata and use a new operation UUID while preserving the event ID.
          await enqueue(db, { kind, id, value } as Change)
        }
      }
      await materialize(db)
    }
    await db.syncState.put({ ...state, guestDecision: importData ? 'imported' : 'skipped' })
  })
}
