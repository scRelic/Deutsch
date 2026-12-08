import { getDatabase } from './database'
import { enqueue } from './syncLocal'
import { checkAnswer, generateTraining, type Question, type TrainingSession, type TrainingSettings } from './training'

function createSession(settings: TrainingSettings, questions: Question[]): TrainingSession {
  const token = globalThis.crypto.randomUUID?.() ?? Array.from(crypto.getRandomValues(new Uint32Array(4))).join('-')
  return { id: 'active', token, settings: { ...settings }, questions, answers: [], index: 0, startedAt: Date.now() }
}

export function beginTraining(settings: TrainingSettings, canListen: boolean, targetIds?: ReadonlySet<number>) {
  const db = getDatabase()
  return db.transaction('rw', [db.words, db.reviews, db.trainingSessions], async () => {
    const active = await db.trainingSessions.get('active')
    if (active && active.finishedAt === undefined) return true
    const words = await db.words.toArray()
    const reviews = new Map((await db.reviews.toArray()).map((review) => [review.id, review]))
    const questions = generateTraining(words, reviews, settings, Date.now(), canListen, Math.random, targetIds)
    if (!questions.length) return false
    await db.trainingSessions.put(createSession(settings, questions))
    return true
  })
}

export function submitTrainingAnswer(token: string, index: number, value: string | null) {
  const db = getDatabase()
  return db.transaction('rw', db.trainingSessions, async () => {
    const session = await db.trainingSessions.get('active')
    if (!session || session.token !== token || session.finishedAt !== undefined || session.index !== index
      || session.answers.length !== index || !session.questions[index]) return
    const question = session.questions[index]
    if (value !== null && (!value.trim() || (question.options && !question.options.includes(value)))) return
    if (value === null && question.exercise !== 'listening') return
    session.answers.push({ ...checkAnswer(question, value), answeredAt: Math.max(Date.now(), session.startedAt) })
    await db.trainingSessions.put(session)
  })
}

export function advanceTraining(token: string, index: number) {
  const db = getDatabase()
  return db.transaction('rw', [db.trainingSessions, db.trainingHistory, db.outbox, db.syncRecords], async () => {
    const session = await db.trainingSessions.get('active')
    if (!session || session.token !== token || session.finishedAt !== undefined || session.index !== index || !session.answers[index]) return
    if (index + 1 === session.questions.length) {
      const { id: _id, ...result } = session
      const finishedAt = Math.max(Date.now(), session.startedAt)
      const entry = { ...result, finishedAt }
      await db.trainingHistory.add(entry)
      await enqueue(db, { kind: 'training', id: token, value: entry })
      session.finishedAt = finishedAt
    } else {
      session.index++
    }
    await db.trainingSessions.put(session)
  })
}

export function retryTraining(token: string) {
  const db = getDatabase()
  return db.transaction('rw', db.trainingSessions, db.trainingHistory, async () => {
    const active = await db.trainingSessions.get('active')
    if (active && active.finishedAt === undefined) return
    const result = await db.trainingHistory.get(token)
    if (!result) return
    const questions = result.questions.filter((_, index) => result.answers[index]?.outcome === 'incorrect')
    if (questions.length) await db.trainingSessions.put(createSession(result.settings, questions))
  })
}
