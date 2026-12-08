import { readFile } from 'node:fs/promises'
import { packLevels, validatePack } from '../src/wordPackSchema.ts'

const ids = new Set()
const keys = new Set()
for (const level of packLevels) {
  const path = new URL(`../src/word-packs/${level.toLowerCase()}.json`, import.meta.url)
  const data = JSON.parse(await readFile(path, 'utf8'))
  const entries = validatePack(data, level, ids, keys)
  console.log(`${level}: ${entries.length} записів`)
}
console.log(`Перевірено ${ids.size} унікальних записів.`)
