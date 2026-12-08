import { randomUUID } from 'node:crypto'
import { Router } from 'express'
import type { Pool, PoolClient } from 'pg'
import { asUser } from './db.ts'
import { wordId, wordInput, wordQuery } from './schema.ts'

const columns = 'id, german, ukrainian, level, category, topic, example, example_translation, grammar'
const uuidPattern = '^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$'
const userWords = `
  SELECT entity_id AS id, payload->>'german' AS german, payload->>'ukrainian' AS ukrainian,
    (payload->>'level')::word_level AS level, (payload->>'category')::word_category AS category,
    (payload->>'topic')::word_topic AS topic, payload->>'example' AS example,
    payload->>'exampleTranslation' AS example_translation,
    payload - ARRAY['german', 'ukrainian', 'level', 'category', 'topic', 'example', 'exampleTranslation', 'createdAt'] AS grammar,
    (payload->>'createdAt')::timestamptz AS created_at, updated_at
  FROM sync_records
  WHERE user_id = $1 AND kind = 'word' AND payload <> 'null'::jsonb AND entity_id ~ '${uuidPattern}'
`
const filters = `($1::word_level IS NULL OR level = $1)
  AND ($2::word_category IS NULL OR category = $2)
  AND ($3::word_topic IS NULL OR topic = $3)
  AND ($4::text IS NULL OR strpos(lower(german), lower($4)) > 0 OR strpos(lower(ukrainian), lower($4)) > 0)`

interface WordRow {
  id: string
  german: string
  ukrainian: string
  level: string
  category: string
  topic: string | null
  example: string
  example_translation: string
  grammar: Record<string, unknown>
  created_at?: Date
  updated_at?: Date
  source_url?: string | null
  source_license?: string | null
}

function serialize(row: WordRow) {
  const { example_translation: exampleTranslation, created_at: createdAt, updated_at: updatedAt,
    source_url: sourceUrl, source_license: sourceLicense, grammar, ...word } = row
  return { ...grammar, ...word, exampleTranslation, createdAt, updatedAt, sourceUrl, sourceLicense }
}

function filtersFor(query: unknown) {
  const { level, category, topic, q, limit, offset } = wordQuery.parse(query)
  return { values: [level, category, topic, q, limit + 1, offset], limit, offset }
}

function page(rows: WordRow[], limit: number, offset: number) {
  return { words: rows.slice(0, limit).map(serialize), nextOffset: rows.length > limit ? offset + limit : null }
}

function customKey(value: { german: string; category: string; article?: string }) {
  return JSON.stringify([value.category, value.german.normalize('NFKC').trim().replace(/\s+/gu, ' ').toLowerCase(), value.article ?? ''])
}

async function writeWord(client: PoolClient, userId: string, id: string, body: unknown, action: 'create' | 'update' | 'delete') {
  await client.query('SELECT pg_advisory_xact_lock(hashtextextended($1, 35270))', [userId])
  const { rows } = await client.query<{ entity_id: string; payload: { createdAt: string; german: string; category: string; article?: string; sourceUrl?: string } }>(
    `SELECT entity_id, payload FROM sync_records
     WHERE user_id = $1 AND kind = 'word' AND payload <> 'null'::jsonb AND entity_id ~ '${uuidPattern}'`, [userId],
  )
  const current = rows.find(({ entity_id }) => entity_id === id)
  if (action !== 'create' && !current) return { status: 404 }
  let payload: object | null = null
  if (action !== 'delete') {
    const { lexicalKey, grammar, ...word } = wordInput.parse(body)
    if (rows.some((row) => row.entity_id !== id && customKey(row.payload) === lexicalKey)) return { status: 409 }
    payload = { ...word, ...grammar, createdAt: current?.payload.createdAt ?? new Date().toISOString(), sourceUrl: current?.payload.sourceUrl }
  }
  await client.query(`
    INSERT INTO sync_records (user_id, kind, entity_id, payload, operation_id)
    VALUES ($1, 'word', $2, $3, $4)
    ON CONFLICT (user_id, kind, entity_id) DO UPDATE SET
      payload = EXCLUDED.payload, operation_id = EXCLUDED.operation_id, version = DEFAULT, updated_at = now()`,
  [userId, id, JSON.stringify(payload), randomUUID()])
  if (action === 'delete') return { status: 204 }
  const updated = await client.query<WordRow>(`SELECT * FROM (${userWords}) owned WHERE id = $2`, [userId, id])
  return { status: action === 'create' ? 201 : 200, word: serialize(updated.rows[0]) }
}

export function dictionaryRoutes(pool: Pool) {
  const router = Router()
  router.get('/', async (req, res) => {
    const { values, limit, offset } = filtersFor(req.query)
    const { rows } = await pool.query<WordRow>(
      `SELECT ${columns}, source_url, source_license FROM dictionary_words
       WHERE ${filters} ORDER BY german, id LIMIT $5 OFFSET $6`, values,
    )
    res.json(page(rows, limit, offset))
  })
  return router
}

export function userWordRoutes(pool: Pool) {
  const router = Router()
  router.get('/', async (req, res) => {
    const userId: string = res.locals.user.id
    const { values, limit, offset } = filtersFor(req.query)
    const { rows } = await asUser(pool, userId, (client) => client.query<WordRow>(
      `SELECT * FROM (${userWords.replace('$1', '$7')}) owned WHERE ${filters}
       ORDER BY created_at DESC, id LIMIT $5 OFFSET $6`, [...values, userId],
    ))
    res.json(page(rows, limit, offset))
  })

  router.post('/', async (req, res) => {
    const userId: string = res.locals.user.id
    const id = randomUUID()
    const result = await asUser(pool, userId, (client) => writeWord(client, userId, id, req.body, 'create'))
    if (result.status === 409) return res.status(409).json({ error: 'DUPLICATE_WORD' })
    res.location(`/api/words/${id}`).status(201).json({ word: result.word })
  })

  router.get('/:id', async (req, res) => {
    const userId: string = res.locals.user.id
    const id = wordId.parse(req.params.id)
    const { rows } = await asUser(pool, userId, (client) => client.query<WordRow>(
      `SELECT * FROM (${userWords}) owned WHERE id = $2`, [userId, id],
    ))
    if (!rows[0]) return res.status(404).json({ error: 'NOT_FOUND' })
    res.json({ word: serialize(rows[0]) })
  })

  router.put('/:id', async (req, res) => {
    const userId: string = res.locals.user.id
    const id = wordId.parse(req.params.id)
    const result = await asUser(pool, userId, (client) => writeWord(client, userId, id, req.body, 'update'))
    if (result.status === 404) return res.status(404).json({ error: 'NOT_FOUND' })
    if (result.status === 409) return res.status(409).json({ error: 'DUPLICATE_WORD' })
    res.json({ word: result.word })
  })

  router.delete('/:id', async (req, res) => {
    const userId: string = res.locals.user.id
    const id = wordId.parse(req.params.id)
    const result = await asUser(pool, userId, (client) => writeWord(client, userId, id, undefined, 'delete'))
    if (result.status === 404) return res.status(404).json({ error: 'NOT_FOUND' })
    res.status(204).end()
  })
  return router
}
