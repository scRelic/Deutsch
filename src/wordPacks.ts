import type { Word } from './data'
import { packLevels, validatePack, type PackLevel } from './wordPackSchema'
import a1 from './word-packs/a1.json'
import a2 from './word-packs/a2.json'
import b1 from './word-packs/b1.json'

const raw = { A1: a1, A2: a2, B1: b1 }
const ids = new Set<string>()
const keys = new Set<string>()

export const wordPacks = packLevels.map((level) => ({ level, entries: validatePack(raw[level], level, ids, keys) }))
const entries = wordPacks.flatMap((pack) => pack.entries)
const byKey = new Map(entries.map((entry) => [entry.word.key, entry]))
const byId = new Map(entries.map((entry) => [entry.id, entry]))

export const packEntries = (level: PackLevel) => wordPacks.find((pack) => pack.level === level)?.entries ?? []
export const wordTopic = (word: Word) => word.topic ?? byKey.get(word.key)?.word.topic
export const wordSource = (word: Word) => (word.packId ? byId.get(word.packId)?.source : undefined) ?? word.sourceUrl
export const packAttribution = {
  title: 'Wiktionary (німецькомовне видання) та його автори',
  url: 'https://de.wiktionary.org/',
  license: 'CC BY-SA 4.0',
  licenseUrl: 'https://creativecommons.org/licenses/by-sa/4.0/',
  changes: 'Вибір лексем, тематична розмітка, адаптація граматичних форм, власні переклади та приклади Deutsch.',
}
