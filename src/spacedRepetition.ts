import type { CategoryId, Word, WordFields } from './data'

export const intervals = [1, 3, 5, 7, 14, 30, 60] as const
export const ratings = [
  { id: 'again', label: 'Не пам’ятаю' },
  { id: 'hard', label: 'Важко' },
  { id: 'good', label: 'Добре' },
  { id: 'easy', label: 'Легко' },
] as const

export type Rating = (typeof ratings)[number]['id']
export type Counts = Record<Rating, number>
export const emptyCounts = (): Counts => ({ again: 0, hard: 0, good: 0, easy: 0 })
export const answerCount = (counts: Counts) => counts.again + counts.hard + counts.good + counts.easy

export interface Review {
  id: number
  stage: number
  nextAt: number
  lastAt: number | null
  errors: number
  successes: number
}

export interface StudyFilters {
  level: WordFields['level'] | ''
  category: CategoryId | ''
}

export interface Session {
  id: 'active'
  token: string
  revision: number
  filters: StudyFilters
  pending: number[]
  answered: number[]
  counts: Counts
}

export interface DailyActivity {
  day: string
  introduced: number
  answers: number
}

export function localDay(timestamp: number) {
  const date = new Date(timestamp)
  return [date.getFullYear(), date.getMonth() + 1, date.getDate()]
    .map((part) => String(part).padStart(2, '0')).join('-')
}

export function localDateTime(timestamp: number) {
  const date = new Date(timestamp)
  const time = [date.getHours(), date.getMinutes()].map((part) => String(part).padStart(2, '0')).join(':')
  return `${localDay(timestamp)}T${time}`
}

export function reviewStatus(review?: Review) {
  if (!review || review.lastAt === null) return 'Нове'
  if (review.stage < 0) return 'Вивчається'
  if (review.stage === intervals.length - 1) return 'Вивчене'
  return 'На повторенні'
}

export function nextStep(previousStage: number, rating: Rating, now: number, utc = false) {
  if (rating === 'again') return { stage: -1, nextAt: now + 10 * 60_000, label: '10 хв' }
  const advance = rating === 'hard' ? 0 : rating === 'good' ? 1 : 2
  const stage = Math.min(previousStage + advance, intervals.length - 1)
  const days = rating === 'hard' ? 1 : intervals[stage]
  const date = new Date(now)
  if (utc) date.setUTCDate(date.getUTCDate() + days)
  else date.setDate(date.getDate() + days)
  const unit = days === 1 ? 'день' : days === 3 ? 'дні' : 'днів'
  return { stage, nextAt: date.getTime(), label: `${days} ${unit}` }
}

export function gradeReview(id: number, previous: Review | undefined, rating: Rating, now: number, utc = false): Review {
  const { stage, nextAt } = nextStep(previous?.stage ?? -1, rating, now, utc)
  return {
    id, stage, nextAt, lastAt: now,
    errors: (previous?.errors ?? 0) + Number(rating === 'again'),
    successes: (previous?.successes ?? 0) + Number(rating !== 'again'),
  }
}

export function buildQueue(
  words: Word[], reviews: ReadonlyMap<number, Review>, now: number, availableNew: number,
  filters: StudyFilters = { category: '', level: '' },
) {
  const scheduled: { word: Word; nextAt: number; isNew: boolean }[] = []
  const fresh: Word[] = []
  const today = localDay(now)
  for (const word of words) {
    if ((filters.category && word.category !== filters.category) || (filters.level && word.level !== filters.level)) continue
    const review = reviews.get(word.id)
    if (review && review.nextAt > now) continue
    if (review) scheduled.push({ word, nextAt: review.nextAt, isNew: review.lastAt === null })
    else fresh.push(word)
  }
  let newSlots = Math.max(0, availableNew)
  const due = scheduled.sort((a, b) => a.nextAt - b.nextAt || a.word.id - b.word.id).filter(({ isNew }) => {
    if (!isNew) return true
    if (!newSlots) return false
    newSlots--
    return true
  })
  const overdue = due.filter(({ nextAt }) => localDay(nextAt) < today).map(({ word }) => word)
  const dueToday = due.slice(overdue.length).map(({ word }) => word)
  return { overdue, dueToday, fresh: fresh.slice(0, newSlots) }
}
