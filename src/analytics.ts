import { germanLabel, normalizeText, prepareWord, type Word } from './data'
import { gradeReview, intervals, type Review } from './spacedRepetition'
import { trainingModes, type Question, type TrainingSession } from './training'
import type { Change } from './syncTypes'

const dayMs = 86_400_000
export function dayNumber(timestamp: number) {
  const date = new Date(timestamp)
  return Math.round(Date.UTC(date.getFullYear(), date.getMonth(), date.getDate()) / dayMs)
}

export function dateForDay(day: number) {
  return new Date(day * dayMs)
}

export interface DayStats {
  newWords: number
  reviews: number
  training: number
  milliseconds: number
}

export const emptyDay = (): DayStats => ({ newWords: 0, reviews: 0, training: 0, milliseconds: 0 })
export const wasActive = (day?: DayStats) => Boolean(day && (day.reviews || day.training || day.milliseconds))

export function streaks(days: ReadonlyMap<number, DayStats>, today: number) {
  const active = [...days].filter(([day, value]) => day <= today && wasActive(value)).map(([day]) => day).sort((a, b) => a - b)
  let best = 0
  let run = 0
  let last = -Infinity
  for (const day of active) {
    run = day === last + 1 ? run + 1 : 1
    best = Math.max(best, run)
    last = day
  }
  return { current: last >= today - 1 ? run : 0, best }
}

export function addActiveTime(windows: { start: number; end: number }[], days: Map<number, DayStats>, now: number) {
  const merged: { start: number; end: number }[] = []
  for (const { start, end: originalEnd } of [...windows].sort((a, b) => a.start - b.start)) {
    const end = Math.min(now, originalEnd)
    if (start >= end) continue
    const last = merged.at(-1)
    if (last && start <= last.end) last.end = Math.max(last.end, end)
    else merged.push({ start, end })
  }
  for (const { start, end } of merged) {
    let cursor = start
    while (cursor < end) {
      const midnight = new Date(cursor)
      midnight.setHours(24, 0, 0, 0)
      const stop = Math.min(end, midnight.getTime())
      const day = dayNumber(cursor)
      const value = days.get(day) ?? emptyDay()
      value.milliseconds += stop - cursor
      days.set(day, value)
      cursor = stop
    }
  }
}

export function summarizeLearning(changes: Change[], words: Word[], activeSession: TrainingSession | undefined, now: number) {
  const days = new Map<number, DayStats>()
  const reviewProgress = new Map<string, Review>()
  const learned = new Set<string>()
  const firstReview = new Map<string, number>()
  const legacyIntroduced = new Set<string>()
  const wordsBySync = new Map(words.flatMap((word) => word.syncId ? [[word.syncId, word] as const] : []))
  const wordsByKey = new Map(words.map((word) => [word.key, word]))
  const wordsByLabel = new Map(words.map((word) => [normalizeText(germanLabel(word)), word]))
  const hard = new Map<number, { word: Word; reviewErrors: number; trainingErrors: number }>()
  const errors = new Map<string, { exercise: Question['exercise']; answer: string; expected: string; count: number; wordIds: Set<number> }>()
  const accuracy = new Map(trainingModes.map(({ id }) => [id, { correct: 0, total: 0 }]))
  const training = new Map<string, Pick<TrainingSession, 'answers' | 'questions' | 'settings' | 'finishedAt'>>()
  const changesByKey = new Map(changes.map((change) => [`${change.kind}:${change.id}`, change]))
  const windows: { start: number; end: number }[] = []

  function forDay(day: number) {
    const item = days.get(day) ?? emptyDay()
    days.set(day, item)
    return item
  }

  function findWord(syncId: string) {
    const word = wordsBySync.get(syncId)
    if (word) return word
    const source = changesByKey.get(`word:${syncId}`)
    if (source?.kind === 'word' && source.value) return wordsByKey.get(prepareWord(source.value, source.value.createdAt).key)
  }

  function mistake(word: Word | undefined, type: 'reviewErrors' | 'trainingErrors', count = 1) {
    if (!word || !count) return
    const entry = hard.get(word.id) ?? { word, reviewErrors: 0, trainingErrors: 0 }
    entry[type] += count
    hard.set(word.id, entry)
  }

  for (const change of changesByKey.values()) {
    if (change.kind === 'learningTime') windows.push(change.value)
    if (change.kind === 'training') training.set(change.id, change.value)
    if (change.kind === 'activity') {
      const [year, month, day] = change.value.day.split('-').map(Number)
      const item = forDay(Date.UTC(year, month - 1, day) / dayMs)
      item.reviews += change.value.answers
      item.newWords += change.value.introduced
    }
    if (change.kind !== 'review') continue
    const event = change.value
    const word = findWord(event.wordId)
    const key = word?.syncId ?? event.wordId
    const previous = reviewProgress.get(key)
    if ('baseline' in event) {
      if (event.baseline.lastAt != null) legacyIntroduced.add(key)
      mistake(word, 'reviewErrors', event.baseline.errors)
      if (event.baseline.stage === intervals.length - 1) learned.add(key)
      if (!previous || (event.baseline.lastAt ?? -1) >= (previous.lastAt ?? -1)) reviewProgress.set(key, { ...event.baseline, id: word?.id ?? 0 })
      continue
    }
    const at = Math.min(now, event.at)
    const day = dayNumber(at)
    const item = forDay(day)
    item.reviews++
    firstReview.set(key, Math.min(firstReview.get(key) ?? day, day))
    if (event.rating === 'again') mistake(word, 'reviewErrors')
    const progress = gradeReview(word?.id ?? 0, previous, event.rating, Math.max(at, previous?.lastAt ?? 0), true)
    if (progress.stage === intervals.length - 1) learned.add(key)
    reviewProgress.set(key, progress)
  }
  for (const [key, day] of firstReview) if (!legacyIntroduced.has(key)) forDay(day).newWords++

  if (activeSession && !training.has(activeSession.token)) training.set(activeSession.token, activeSession)
  for (const session of training.values()) {
    session.answers.forEach((answer, index) => {
      const question = session.questions[index]
      if (!question || answer.outcome === 'skipped') return
      const at = answer.answeredAt ?? session.finishedAt
      if (at !== undefined) forDay(dayNumber(Math.min(at, now))).training++
      const byMode = [...new Set([question.exercise, session.settings.mode])]
      for (const mode of byMode) {
        const score = accuracy.get(mode)!
        score.total++
        if (answer.outcome === 'correct') score.correct++
      }
      if (answer.outcome !== 'incorrect') return
      let label = question.prompt
      if (question.exercise === 'articles') label = `${question.expected} ${question.prompt}`
      else if (['writing', 'ua-de', 'listening'].includes(question.exercise)) label = question.expected
      const word = question.wordSyncId ? findWord(question.wordSyncId) : wordsByLabel.get(normalizeText(label))
      mistake(word, 'trainingErrors')
      const key = JSON.stringify([question.exercise, answer.value.trim(), answer.expected.trim()])
      const item = errors.get(key) ?? { exercise: question.exercise, answer: answer.value, expected: answer.expected, count: 0, wordIds: new Set<number>() }
      item.count++
      if (word) item.wordIds.add(word.id)
      errors.set(key, item)
    })
  }
  addActiveTime(windows, days, now)
  const hardest = [...hard.values()].sort((a, b) =>
    b.reviewErrors + b.trainingErrors - a.reviewErrors - a.trainingErrors || a.word.german.localeCompare(b.word.german, 'de'))
  return {
    days, learned: learned.size, accuracy, hardest,
    errors: [...errors.values()].sort((a, b) => b.count - a.count),
    streak: streaks(days, dayNumber(now)),
  }
}

export function reviewForecast(reviews: ReadonlyMap<number, Review>, today: number) {
  const counts = Array.from({ length: 7 }, () => 0)
  for (const review of reviews.values()) {
    const offset = Math.max(0, dayNumber(review.nextAt) - today)
    if (offset < counts.length) counts[offset]++
  }
  return counts
}
