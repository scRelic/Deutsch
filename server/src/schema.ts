import { z } from 'zod'

const levels = ['A1', 'A2', 'B1', 'B2', 'C1', 'C2'] as const
const categories = ['verb', 'noun', 'adjective', 'adverb', 'pronoun', 'preposition', 'conjunction', 'numeral', 'phrase'] as const
const topics = ['everyday', 'food', 'animals', 'education', 'travel', 'home', 'services', 'work'] as const
const article = z.enum(['der', 'die', 'das'])
const noNul = (value: string) => !value.includes('\0')
const text = (max: number) => z.string().trim().min(1).max(max).refine(noNul)
const optionalText = (max: number) => z.string().trim().max(max).refine(noNul)
const form = optionalText(160).optional()
const nounPrefix = /^(der|die|das)\s+/iu

export const wordInput = z.strictObject({
  german: text(160),
  ukrainian: text(300),
  level: z.enum(levels),
  category: z.enum(categories),
  topic: z.enum(topics).optional(),
  example: optionalText(800).default(''),
  exampleTranslation: optionalText(800).default(''),
  article: article.optional(),
  plural: form,
  present: z.strictObject({ ich: form, du: form, er: form, wir: form, ihr: form, sie: form }).optional(),
  preterite: form,
  participle: form,
  auxiliary: z.enum(['haben', 'sein']).optional(),
  comparative: form,
  superlative: form,
}).superRefine((word, ctx) => {
  const grammar = {
    noun: ['article', 'plural'],
    verb: ['present', 'preterite', 'participle', 'auxiliary'],
    adjective: ['comparative', 'superlative'],
  } as const
  for (const [category, fields] of Object.entries(grammar)) {
    if (word.category === category) continue
    for (const field of fields) if (word[field] !== undefined) {
      ctx.addIssue({ code: 'custom', path: [field], message: 'Unexpected grammatical field for this category.' })
    }
  }
  if (word.category === 'noun') {
    const prefix = nounPrefix.exec(word.german)
    if (prefix && word.article && prefix[1].toLowerCase() !== word.article) {
      ctx.addIssue({ code: 'custom', path: ['article'], message: 'Headword and article do not match.' })
    }
  }
}).transform(({ german: input, ukrainian, category, level, topic, example, exampleTranslation, ...grammar }) => {
  const prefix = category === 'noun' ? nounPrefix.exec(input) : null
  const german = (prefix ? input.slice(prefix[0].length) : input).normalize('NFC')
  const normalized = german.normalize('NFKC').trim().replace(/\s+/gu, ' ').toLowerCase()
  if (prefix && !grammar.article) grammar.article = article.parse(prefix[1].toLowerCase())
  const lexicalKey = JSON.stringify([category, normalized, grammar.article ?? ''])
  return { german, ukrainian, category, level, topic, example, exampleTranslation, grammar, lexicalKey }
})

const pageNumber = (min: number, max: number, fallback: number) =>
  z.string().regex(/^\d{1,6}$/u).transform(Number).pipe(z.number().int().min(min).max(max)).default(fallback)

export const wordQuery = z.strictObject({
  level: z.enum(levels).optional(),
  category: z.enum(categories).optional(),
  topic: z.enum(topics).optional(),
  q: text(160).optional(),
  limit: pageNumber(1, 100, 50),
  offset: pageNumber(0, 100000, 0),
})

const email = z.email().max(254)
const password = z.string().min(12).max(128).refine(noNul)
export const signUpInput = z.strictObject({ email, password, name: text(100) })
export const signInInput = z.strictObject({ email, password, rememberMe: z.boolean().optional() })
export const wordId = z.uuid()
