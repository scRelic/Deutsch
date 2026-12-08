export interface LearningGoals {
  newWords: number
  reviews: number
  minutes: number
}

export const defaultGoals: LearningGoals = { newWords: 5, reviews: 15, minutes: 10 }

export const goalFields = [
  { key: 'newWords', label: 'Нові слова', max: 100 },
  { key: 'reviews', label: 'Повторення', max: 1000 },
  { key: 'minutes', label: 'Хвилини навчання', max: 240 },
] as const
