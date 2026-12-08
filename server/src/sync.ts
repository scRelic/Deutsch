import { Router } from 'express'
import type { Pool } from 'pg'
import { z } from 'zod'
import { asUser } from './db.ts'
import { wordInput } from './schema.ts'

const account = z.string().min(1).max(128)
const version = z.number().int().min(0).max(Number.MAX_SAFE_INTEGER)
const uuid = z.uuid()
const wordId = z.string().regex(/^(?:seed-[1-9][0-9]*|pack-de-[a-z0-9-]+|[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12})$/u).max(120)
const date = z.number().int().min(0).max(8_640_000_000_000_000)
const count = z.number().int().min(0).max(1_000_000)
const rating = z.enum(['again', 'hard', 'good', 'easy'])
const day = z.string().regex(/^\d{4}-\d{2}-\d{2}$/u)
const baseline = z.strictObject({ stage: z.number().int().min(-1).max(6), nextAt: date, lastAt: date.nullable(), errors: count, successes: count })
const review = z.union([
  z.strictObject({ wordId, at: date, rating }),
  z.strictObject({ wordId, at: date, baseline }),
])

const portableWord = z.record(z.string(), z.unknown()).transform((raw, ctx) => {
  const { createdAt, packId, sourceUrl, ...fields } = raw
  const parsed = wordInput.safeParse(fields)
  const metadata = z.strictObject({
    createdAt: z.iso.datetime(),
    packId: z.string().regex(/^de-[a-z0-9-]+$/u).max(100).optional(),
    sourceUrl: z.string().max(512).regex(/^https:\/\/de\.wiktionary\.org\/wiki\/[^\s]+$/u).optional(),
  }).safeParse({ createdAt, packId, sourceUrl })
  if (!parsed.success || !metadata.success) {
    ctx.addIssue({ code: 'custom', message: 'Invalid word.' })
    return z.NEVER
  }
  const { grammar, lexicalKey: _key, ...word } = parsed.data
  return { ...word, ...grammar, ...metadata.data }
})

const trainingMode = z.enum(['de-ua', 'ua-de', 'writing', 'articles', 'grammar', 'listening', 'mixed'])
const snapshotText = z.string().max(4000)
const question = z.strictObject({
  wordId: z.number().int().positive(), exercise: trainingMode.exclude(['mixed']), prompt: snapshotText,
  wordSyncId: wordId.optional(),
  language: z.enum(['de', 'uk']), expected: snapshotText,
  accepted: z.array(snapshotText).max(500), options: z.array(snapshotText).max(4).optional(), audio: snapshotText.optional(),
  translation: snapshotText, example: snapshotText, exampleTranslation: snapshotText, explanation: snapshotText.optional(),
})
const training = z.strictObject({
  token: z.string().regex(/^[a-zA-Z0-9-]+$/u).max(100),
  settings: z.strictObject({
    mode: trainingMode, size: z.union([z.literal(10), z.literal(20), z.literal(30)]),
    source: z.enum(['all', 'due']), level: z.enum(['', 'A1', 'A2', 'B1', 'B2', 'C1', 'C2']),
    category: z.enum(['', 'noun', 'verb', 'adjective', 'adverb', 'pronoun', 'preposition', 'conjunction', 'numeral', 'phrase']),
  }),
  questions: z.array(question).min(1).max(30),
  answers: z.array(z.strictObject({ value: snapshotText, outcome: z.enum(['correct', 'incorrect', 'skipped']), expected: snapshotText, hint: snapshotText.optional(), answeredAt: date.optional() })).max(30),
  index: z.number().int().min(0).max(29), startedAt: date, finishedAt: date,
}).refine((value) => value.questions.length === value.answers.length && value.finishedAt >= value.startedAt)

const operation = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('word'), id: wordId, value: portableWord.nullable(), initial: z.boolean().optional() }),
  z.object({ kind: z.literal('review'), id: uuid, value: review }),
  z.object({ kind: z.literal('schedule'), id: wordId, value: z.strictObject({ nextAt: date }) }),
  z.object({ kind: z.literal('training'), id: z.string().max(100), value: training }).refine(({ id, value }) => id === value.token),
  z.object({ kind: z.literal('limit'), id: z.literal('newLimit'), value: z.strictObject({ value: z.number().int().min(0).max(100) }) }),
  z.object({ kind: z.literal('goals'), id: z.literal('daily'), value: z.strictObject({
    newWords: z.number().int().min(0).max(100), reviews: z.number().int().min(0).max(1000), minutes: z.number().int().min(0).max(240),
  }) }),
  z.object({ kind: z.literal('learningTime'), id: uuid, value: z.strictObject({ start: date, end: date })
    .refine(({ start, end }) => end > start && end - start <= 20_000) }),
  z.object({ kind: z.literal('pack'), id: z.enum(['A1', 'A2', 'B1']), value: z.strictObject({}) }),
  z.object({ kind: z.literal('activity'), id: uuid, value: z.strictObject({ day, answers: count, introduced: count }) }),
]).and(z.object({ opId: uuid, baseVersion: version, parent: uuid.optional() }))

type Operation = z.output<typeof operation>
type Row = { kind: string; entity_id: string; payload: unknown; version: string; operation_id: string }

function view(row: Row) {
  return { kind: row.kind, id: row.entity_id, key: `${row.kind}:${row.entity_id}`, value: row.payload, version: Number(row.version) }
}
type Receipt = { opId: string; outcome: string; record: ReturnType<typeof view> }

function payload(change: Operation) {
  if (change.kind === 'learningTime') {
    const end = Math.min(Date.now(), change.value.end)
    return { start: Math.max(0, end - (change.value.end - change.value.start)), end }
  }
  // Order comes from the server version. The device time is only a scheduling hint.
  if (change.kind !== 'review') return change.value
  const now = Date.now()
  const at = Math.min(now, change.value.at)
  if ('rating' in change.value) return { ...change.value, at }
  const lastAt = change.value.baseline.lastAt
  return { ...change.value, at, baseline: { ...change.value.baseline, lastAt: lastAt === null ? null : Math.min(now, lastAt) } }
}

export function syncRoutes(pool: Pool) {
  const router = Router()
  const pushBody = z.strictObject({ accountId: account, operations: z.array(operation).min(1).max(25) })
  const pullQuery = z.strictObject({ accountId: account, cursor: z.string().regex(/^\d{1,16}$/u).transform(Number).pipe(version) })
  router.post('/push', async (req, res) => {
    if (!req.is('application/json')) return res.status(415).json({ error: 'UNSUPPORTED_MEDIA_TYPE' })
    const { accountId, operations } = pushBody.parse(req.body)
    if (accountId !== res.locals.user.id) return res.status(403).json({ error: 'ACCOUNT_CHANGED' })
    const receipts = await asUser(pool, accountId, async (client) => {
      // Serialize commits for this account so a pull cursor cannot jump past an uncommitted record.
      await client.query('SELECT pg_advisory_xact_lock(hashtextextended($1, 35270))', [accountId])
      const previous = await client.query<{ operation_id: string; receipt: Receipt }>(
        'SELECT operation_id, receipt FROM sync_receipts WHERE user_id = $1 AND operation_id = ANY($2::uuid[])',
        [accountId, operations.map(({ opId }) => opId)],
      )
      const currentRows = await client.query<Row>(`
        SELECT records.* FROM sync_records AS records
        JOIN (SELECT DISTINCT kind, id FROM jsonb_to_recordset($2::jsonb) AS entity(kind text, id text)) AS requested
          ON requested.kind = records.kind AND requested.id = records.entity_id
        WHERE records.user_id = $1`, [accountId, JSON.stringify(operations.map(({ kind, id }) => ({ kind, id })))])
      const entities = new Map(currentRows.rows.map((row) => [view(row).key, row]))
      const knownReceipts = new Map(previous.rows.map(({ operation_id, receipt }) => [operation_id, receipt]))
      const additions: { operation_id: string; operation: Operation; receipt: Receipt }[] = []
      const results: Receipt[] = []
      for (const change of operations) {
        const key = `${change.kind}:${change.id}`
        const prior = knownReceipts.get(change.opId)
        if (prior) {
          results.push(prior)
          continue
        }
        const current = entities.get(key)
        let row = current
        let outcome = 'applied'
        const immutable = ['review', 'training', 'activity', 'pack', 'learningTime'].includes(change.kind)
        const deleting = change.kind === 'word' && change.value === null
        const initial = change.kind === 'word' && change.initial
        if (current && (immutable || initial || (deleting && current.payload === null))) outcome = 'unchanged'
        else if (current && ((change.kind === 'word' && current.payload === null)
          || (!deleting && Number(current.version) !== change.baseVersion && current.operation_id !== change.parent))) outcome = 'conflict'
        else {
          row = (await client.query<Row>(`
            INSERT INTO sync_records (user_id, kind, entity_id, payload, operation_id)
            VALUES ($1, $2, $3, $4, $5)
            ON CONFLICT (user_id, kind, entity_id) DO UPDATE SET
              payload = EXCLUDED.payload, operation_id = EXCLUDED.operation_id, version = DEFAULT, updated_at = now()
            RETURNING *`, [accountId, change.kind, change.id, JSON.stringify(payload(change)), change.opId])).rows[0]
          entities.set(key, row)
        }
        if (!row) throw new Error('Missing sync record after operation.')
        const receipt = { opId: change.opId, outcome, record: view(row) }
        additions.push({ operation_id: change.opId, operation: change, receipt })
        knownReceipts.set(change.opId, receipt)
        results.push(receipt)
      }
      if (additions.length) await client.query(`
        INSERT INTO sync_receipts (user_id, operation_id, operation, receipt)
        SELECT $1, operation_id, operation, receipt
        FROM jsonb_to_recordset($2::jsonb) AS entry(operation_id uuid, operation jsonb, receipt jsonb)`,
      [accountId, JSON.stringify(additions)])
      return results
    })
    res.json({ receipts })
  })

  router.get('/pull', async (req, res) => {
    const { accountId, cursor } = pullQuery.parse(req.query)
    if (accountId !== res.locals.user.id) return res.status(403).json({ error: 'ACCOUNT_CHANGED' })
    const { rows } = await asUser(pool, accountId, (client) => client.query<Row>(
      'SELECT * FROM sync_records WHERE user_id = $1 AND version > $2 ORDER BY version LIMIT 51', [accountId, cursor],
    ))
    const records = rows.slice(0, 50).map(view)
    res.json({ records, cursor: records.at(-1)?.version ?? cursor, more: rows.length > 50 })
  })
  return router
}
