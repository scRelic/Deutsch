import { articles, auxiliaries, normalizeText, persons, prepareWord, type Word } from './data.ts'

export const packLevels = ['A1', 'A2', 'B1'] as const
export type PackLevel = (typeof packLevels)[number]

export interface PackEntry {
  id: string
  source: string
  word: Omit<Word, 'id' | 'createdAt' | 'packId' | 'sourceUrl'>
}

function record(value: unknown): Record<string, unknown> {
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw new Error('Очікувався об’єкт.')
  return value as Record<string, unknown>
}

function text(value: unknown, name: string) {
  if (typeof value !== 'string' || !value.trim()) throw new Error(`Обов’язкове поле ${name}.`)
  return value.trim()
}

export function validatePack(raw: unknown, level: PackLevel, ids = new Set<string>(), keys = new Set<string>()): PackEntry[] {
  const file = record(raw)
  if (file.level !== level || !Array.isArray(file.words) || !file.words.length) throw new Error(`Очікувався непорожній набір рівня ${level}.`)
  return file.words.map((value: unknown, index: number) => {
    try {
      const entry = record(value)
      const id = text(entry.id, 'id')
      if (!/^de-[a-z0-9]+(?:-[a-z0-9]+)+$/u.test(id) || ids.has(id)) throw new Error(`Некоректний або повторний ID ${id}.`)
      const source = text(entry.source, 'source')
      const url = new URL(source)
      if (url.protocol !== 'https:' || !url.hostname.includes('.') || url.username || url.password) throw new Error('Потрібне посилання HTTPS на джерело.')
      if (entry.level !== undefined && entry.level !== level) throw new Error('Рівень слова відрізняється від рівня набору.')
      for (const name of ['german', 'ukrainian', 'topic', 'example', 'exampleTranslation']) text(entry[name], name)
      if (!/[а-яіїєґ]/iu.test(entry.ukrainian as string) || !/[а-яіїєґ]/iu.test(entry.exampleTranslation as string)) {
        throw new Error('Потрібен український переклад слова та прикладу.')
      }

      const fields = { ...entry, level }
      if (entry.category === 'noun') {
        if (!articles.some((article) => article === entry.article) || /^(der|die|das)\s/iu.test(entry.german as string)) throw new Error('Вкажіть der, die або das в окремому полі.')
        if (entry.plural === null) Object.assign(fields, { plural: '' })
        else text(entry.plural, 'plural')
      }
      if (entry.category === 'verb') {
        const present = record(entry.present)
        for (const person of persons) text(present[person], `present.${person}`)
        text(entry.preterite, 'preterite')
        text(entry.participle, 'participle')
        if (!auxiliaries.some((auxiliary) => auxiliary === entry.auxiliary)) throw new Error('Допоміжне дієслово має бути haben або sein.')
      }
      if (entry.category === 'adjective') {
        if (entry.comparative === null && entry.superlative === null) Object.assign(fields, { comparative: '', superlative: '' })
        else {
          text(entry.comparative, 'comparative')
          text(entry.superlative, 'superlative')
        }
      }
      const { createdAt: _createdAt, ...word } = prepareWord(fields, '')
      if (word.category === 'noun' && !/^\p{Lu}/u.test(word.german)) throw new Error('Іменник має починатися з великої літери.')
      if (!normalizeText(word.german) || keys.has(word.key)) throw new Error(`Повторне слово ${word.german}.`)
      ids.add(id)
      keys.add(word.key)
      return { id, source, word }
    } catch (reason) {
      throw new Error(`${level}, запис №${index + 1}. ${(reason as Error).message}`)
    }
  })
}
