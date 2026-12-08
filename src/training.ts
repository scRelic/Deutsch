import { articles, germanLabel, normalizeText, persons, type Word } from './data'
import type { Review, StudyFilters } from './spacedRepetition'

export const trainingModes = [
  { id: 'de-ua', label: 'Переклад · DE → UA' },
  { id: 'ua-de', label: 'Переклад · UA → DE' },
  { id: 'writing', label: 'Написання' },
  { id: 'articles', label: 'Артиклі' },
  { id: 'grammar', label: 'Граматика' },
  { id: 'listening', label: 'Аудіювання' },
  { id: 'mixed', label: 'Змішаний режим' },
] as const

export type Mode = (typeof trainingModes)[number]['id']
type Exercise = Exclude<Mode, 'mixed'>

export interface TrainingSettings extends StudyFilters {
  mode: Mode
  size: 10 | 20 | 30
  source: 'all' | 'due'
}

export interface Question {
  wordId: number
  wordSyncId?: string
  exercise: Exercise
  prompt: string
  language: 'de' | 'uk'
  expected: string
  accepted: string[]
  options?: string[]
  audio?: string
  translation: string
  example: string
  exampleTranslation: string
  explanation?: string
}

export interface Answer {
  value: string
  outcome: 'correct' | 'incorrect' | 'skipped'
  expected: string
  hint?: string
  answeredAt?: number
}

export interface TrainingSession {
  id: 'active'
  token: string
  settings: TrainingSettings
  questions: Question[]
  answers: Answer[]
  index: number
  startedAt: number
  finishedAt?: number
}

export type TrainingResult = Omit<TrainingSession, 'id' | 'finishedAt'> & { finishedAt: number }

const aliases = (text: string) => text.split(/[,;/|\n]+/u).map((part) => part.trim()).filter(Boolean)
const translations = (word: Word) => word.category === 'phrase'
  ? word.ukrainian.split(/[;/|\n]+/u).map((part) => part.trim()).filter(Boolean)
  : aliases(word.ukrainian)
const meaning = (text: string) => normalizeText(text).replace(/[’ʼ]/gu, "'").replace(/[.!?…]+$/u, '').trim()
const spelling = (text: string) => text.normalize('NFC').trim().replace(/\s+/gu, ' ')
const germanKey = (text: string) => spelling(text).toLowerCase()

function shuffled<T>(items: readonly T[], random: () => number) {
  const result = [...items]
  for (let index = result.length - 1; index > 0; index--) {
    const other = Math.floor(random() * (index + 1))
    const item = result[index]
    result[index] = result[other]
    result[other] = item
  }
  return result
}

function grammarForms(word: Word) {
  const forms: { title: string; value?: string }[] = []
  if (word.category === 'verb') {
    for (const person of persons) forms.push({ title: `Präsens · ${person === 'sie' ? 'sie (множина)' : person}`, value: word.present?.[person] })
    forms.push(
      { title: 'Präteritum · ich', value: word.preterite },
      { title: 'Partizip II', value: word.participle },
      { title: 'Допоміжне дієслово в Perfekt', value: word.auxiliary },
    )
  } else if (word.category === 'noun') {
    forms.push({ title: 'Множина (без артикля)', value: word.plural?.replace(/\s*\([^)]*\)\s*$/u, '') })
  } else if (word.category === 'adjective') {
    forms.push({ title: 'Komparativ', value: word.comparative }, { title: 'Superlativ', value: word.superlative })
  }
  return forms.filter(({ value }) => Boolean(value?.trim()))
}

export function generateTraining(
  words: Word[], reviews: ReadonlyMap<number, Review>, settings: TrainingSettings,
  now: number, canListen: boolean, random = Math.random, targetIds?: ReadonlySet<number>,
) {
  const byGerman = new Map<string, Word[]>()
  const byMeaning = new Map<string, Word[]>()
  for (const word of words) {
    const key = germanKey(germanLabel(word))
    byGerman.set(key, [...(byGerman.get(key) ?? []), word])
    for (const alias of new Set(translations(word).map(meaning))) {
      byMeaning.set(alias, [...(byMeaning.get(alias) ?? []), word])
    }
  }
  const exercises = trainingModes.flatMap(({ id }) => id === 'mixed' || (id === 'listening' && !canListen) ? [] : [id])
  const candidates = shuffled(words.filter((word) => {
    if (targetIds && !targetIds.has(word.id)) return false
    if (settings.level && word.level !== settings.level) return false
    if (settings.category && word.category !== settings.category) return false
    const review = reviews.get(word.id)
    return settings.source === 'all' || (review !== undefined && review.nextAt <= now)
  }), random)

  function makeQuestion(word: Word, exercise: Exercise): Question | undefined {
    const german = germanLabel(word)
    const base = { wordId: word.id, wordSyncId: word.syncId, exercise, translation: word.ukrainian, example: word.example, exampleTranslation: word.exampleTranslation }
    const result = (prompt: string, language: Question['language'], expected: string, extras: Partial<Question> = {}): Question =>
      ({ ...base, prompt, language, expected, accepted: [expected], ...extras })
    if (exercise === 'listening') {
      if (!canListen) return
      return result('', 'de', german, { audio: german, explanation: 'Запишіть усе, що чуєте. Для іменника потрібен артикль.' })
    }
    if (exercise === 'articles') {
      if (!word.article) return
      const conflicting = words.some((other) => other.article && other.article !== word.article
        && germanKey(other.german) === germanKey(word.german)
        && translations(other).some((alias) => translations(word).some((own) => meaning(own) === meaning(alias))))
      if (conflicting) return
      return result(word.german, 'de', word.article, { options: [...articles], explanation: `У називному відмінку однини: ${german}.` })
    }
    if (exercise === 'grammar') {
      const form = shuffled(grammarForms(word), random)[0]
      if (!form?.value) return
      return result(german, 'de', aliases(form.value)[0] ?? form.value, { accepted: aliases(form.value), explanation: form.title })
    }

    const promptAlias = translations(word)[0]
    if (!promptAlias) return
    const synonyms = byMeaning.get(meaning(promptAlias)) ?? []
    if (exercise === 'writing') {
      const accepted = synonyms.flatMap((entry) => [entry.german, germanLabel(entry)])
      return result(promptAlias, 'uk', german, {
        accepted: [...new Set([german, word.german, ...accepted])],
        explanation: 'Для іменників артикль необов’язковий. Зберігайте німецьке написання та регістр.',
      })
    }

    const toUkrainian = exercise === 'de-ua'
    const expected = toUkrainian ? word.ukrainian : german
    const correctMeanings = new Set((byGerman.get(germanKey(german)) ?? [word])
      .flatMap((entry) => translations(entry).map(meaning)))
    const correctGerman = new Set(synonyms.map((entry) => germanKey(germanLabel(entry))))
    const seen = new Set(toUkrainian ? correctMeanings : correctGerman)
    const alternatives: string[] = []
    for (const other of shuffled(words, random)) {
      const option = toUkrainian ? other.ukrainian : germanLabel(other)
      const keys = toUkrainian ? translations(other).map(meaning) : [germanKey(option)]
      if (!keys.length || keys.some((key) => seen.has(key))) continue
      alternatives.push(option)
      keys.forEach((key) => seen.add(key))
      if (alternatives.length === 3) break
    }
    if (alternatives.length !== 3) return
    return result(toUkrainian ? german : promptAlias, toUkrainian ? 'de' : 'uk', expected, {
      options: shuffled([expected, ...alternatives], random),
    })
  }

  const questions: Question[] = []
  const counts = new Map<Exercise, number>()
  for (const word of candidates) {
    const modes = settings.mode === 'mixed'
      ? shuffled(exercises, random).sort((a, b) => (counts.get(a) ?? 0) - (counts.get(b) ?? 0))
      : [settings.mode]
    for (const mode of modes) {
      const question = makeQuestion(word, mode)
      if (!question) continue
      questions.push(question)
      counts.set(mode, (counts.get(mode) ?? 0) + 1)
      break
    }
    if (questions.length === settings.size) break
  }
  return questions
}

function withoutSpecialLetters(text: string) {
  return text.toLowerCase().replace(/ä/gu, 'ae').replace(/ö/gu, 'oe').replace(/ü/gu, 'ue').replace(/ß/gu, 'ss')
}

function withoutDiacritics(text: string) {
  return text.normalize('NFD').replace(/\p{M}/gu, '').replace(/ß/giu, 'ss').toLowerCase()
}

export function checkAnswer(question: Question, value: string | null): Answer {
  if (value === null) return { value: '', outcome: 'skipped', expected: question.expected }
  if (question.options) return { value, outcome: value === question.expected ? 'correct' : 'incorrect', expected: question.expected }
  const actual = spelling(value)
  for (const expected of question.accepted.map(spelling)) {
    if (actual === expected) return { value, outcome: 'correct', expected }
  }
  const caseMatch = question.accepted.find((expected) => germanKey(expected) === germanKey(actual))
  const letterMatch = question.accepted.find((expected) =>
    withoutSpecialLetters(expected) === withoutSpecialLetters(actual) || withoutDiacritics(expected) === withoutDiacritics(actual))
  return {
    value,
    outcome: 'incorrect',
    expected: caseMatch ?? letterMatch ?? question.expected,
    hint: caseMatch ? 'Зверніть увагу на великі й малі літери. Німецькі іменники пишуться з великої літери.'
      : letterMatch ? 'Перевірте умлаути (ä, ö, ü) та написання ß або ss.'
        : 'Перевірте написання і порівняйте його з правильною відповіддю.',
  }
}

export function trainingStats(answers: Answer[]) {
  const correct = answers.filter(({ outcome }) => outcome === 'correct').length
  const errors = answers.filter(({ outcome }) => outcome === 'incorrect').length
  const skipped = answers.length - correct - errors
  return { correct, errors, skipped, accuracy: correct + errors ? Math.round(correct * 100 / (correct + errors)) : null }
}
