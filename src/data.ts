import { ArrowRight, BookOpen, Hash, Link, MessageCircle, Tag, Timer, User, Zap } from 'lucide-vue-next'

export const categories = [
  { id: 'verb', name: 'Дієслова', icon: Zap, color: 'lime' },
  { id: 'noun', name: 'Іменники', icon: BookOpen, color: 'peach' },
  { id: 'adjective', name: 'Прикметники', icon: Tag, color: 'blue' },
  { id: 'adverb', name: 'Прислівники', icon: Timer, color: 'lavender' },
  { id: 'pronoun', name: 'Займенники', icon: User, color: 'lime' },
  { id: 'preposition', name: 'Прийменники', icon: ArrowRight, color: 'peach' },
  { id: 'conjunction', name: 'Сполучники', icon: Link, color: 'blue' },
  { id: 'numeral', name: 'Числівники', icon: Hash, color: 'lavender' },
  { id: 'phrase', name: 'Фрази', icon: MessageCircle, color: 'lime' },
] as const

export const levels = ['A1', 'A2', 'B1', 'B2', 'C1', 'C2'] as const
export const articles = ['der', 'die', 'das'] as const
export const auxiliaries = ['haben', 'sein'] as const
export const persons = ['ich', 'du', 'er', 'wir', 'ihr', 'sie'] as const
export const topics = [
  { id: 'everyday', name: 'Повсякденне життя' },
  { id: 'food', name: 'Їжа та напої' },
  { id: 'animals', name: 'Тварини' },
  { id: 'education', name: 'Освіта' },
  { id: 'travel', name: 'Подорожі й транспорт' },
  { id: 'home', name: 'Житло' },
  { id: 'services', name: 'Послуги та документи' },
  { id: 'work', name: 'Робота' },
] as const
export type TopicId = (typeof topics)[number]['id']

export type CategoryId = (typeof categories)[number]['id']
type Article = (typeof articles)[number]
type Auxiliary = (typeof auxiliaries)[number]

export interface WordFields {
  german: string
  ukrainian: string
  category: CategoryId
  topic?: TopicId
  level: (typeof levels)[number]
  example: string
  exampleTranslation: string
  article?: Article
  plural?: string
  present?: Partial<Record<(typeof persons)[number], string>>
  preterite?: string
  participle?: string
  auxiliary?: Auxiliary
  comparative?: string
  superlative?: string
}

export interface Word extends WordFields {
  id: number
  createdAt: string
  key: string
  packId?: string
  sourceUrl?: string
  syncId?: string
}

export function wordCount(count: number) {
  const form = new Intl.PluralRules('uk').select(count)
  return `${count} ${form === 'one' ? 'слово' : form === 'few' ? 'слова' : 'слів'}`
}

export function normalizeText(value: string) {
  return value.normalize('NFKC').trim().replace(/\s+/gu, ' ').toLowerCase()
}

export function germanLabel(word: WordFields) {
  return [word.article, word.german].filter(Boolean).join(' ')
}

export function wordKeyPrefix(word: WordFields) {
  return JSON.stringify([word.category, normalizeText(word.german)]).slice(0, -1) + ','
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function option<T extends string>(value: unknown, options: readonly T[], optional = false): T | undefined {
  if (optional && (value === undefined || value === '')) return undefined
  const match = options.find((item) => item === value)
  if (match === undefined) throw new Error('Виберіть допустиме значення поля.')
  return match
}

function field(value: unknown, required = false) {
  if (value === undefined && !required) return ''
  if (typeof value !== 'string' || (required && !value.trim())) {
    throw new Error('Перевірте, чи заповнені обов’язкові текстові поля.')
  }
  return value.normalize('NFC').trim()
}

export function prepareWord(value: unknown, createdAt = new Date().toISOString()): Omit<Word, 'id'> {
  if (!isRecord(value)) throw new Error('Очікувався об’єкт зі словом.')
  const category = option(value.category, categories.map(({ id }) => id))!
  const level = option(value.level, levels)!
  let german = field(value.german, true)
  const word: WordFields = {
    german, category, level,
    topic: option(value.topic, topics.map(({ id }) => id), true),
    ukrainian: field(value.ukrainian, true),
    example: field(value.example),
    exampleTranslation: field(value.exampleTranslation),
  }

  if (category === 'noun') {
    const prefix = /^(der|die|das)\s+/iu.exec(german)
    const typedArticle = option(prefix?.[1].toLowerCase(), articles, true)
    word.article = option(value.article, articles, true) ?? typedArticle
    if (typedArticle && typedArticle !== word.article) throw new Error('Артиклі у слові та у формі відрізняються.')
    if (prefix) german = field(german.slice(prefix[0].length), true)
    word.german = german
    word.plural = field(value.plural)
  }
  if (category === 'verb') {
    const present = value.present ?? {}
    if (!isRecord(present)) throw new Error('Некоректні форми Präsens.')
    word.present = Object.fromEntries(persons.map((person) => [person, field(present[person])]))
    word.preterite = field(value.preterite)
    word.participle = field(value.participle)
    word.auxiliary = option(value.auxiliary, auxiliaries, true)
  }
  if (category === 'adjective') {
    word.comparative = field(value.comparative)
    word.superlative = field(value.superlative)
  }
  return {
    ...word, createdAt,
    key: wordKeyPrefix(word) + JSON.stringify(word.article ?? '') + ']',
  }
}

export function parseImport(text: string) {
  let data: unknown
  try { data = JSON.parse(text) } catch { throw new Error('Файл містить некоректний JSON.') }
  if (!isRecord(data) || data.version !== 1 || !Array.isArray(data.words)) {
    throw new Error('Потрібен JSON словника Deutsch версії 1.')
  }
  return data.words.map((entry: unknown, index: number) => {
    try {
      if (!isRecord(entry) || typeof entry.createdAt !== 'string' || !Number.isFinite(Date.parse(entry.createdAt))) {
        throw new Error('Некоректна дата створення.')
      }
      const word = prepareWord(entry, new Date(entry.createdAt).toISOString())
      if (isRecord(entry.attribution) && entry.attribution.license === 'CC BY-SA 4.0'
        && typeof entry.attribution.source === 'string'
        && /^https:\/\/de\.wiktionary\.org\/wiki\/[^\s]+$/u.test(entry.attribution.source)) {
        return { ...word, sourceUrl: entry.attribution.source }
      }
      return word
    } catch (error) {
      throw new Error(`Запис №${index + 1}. ${(error as Error).message}`)
    }
  })
}
