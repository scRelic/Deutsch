import 'dotenv/config'
import { createHash } from 'node:crypto'
import { readFile, readdir } from 'node:fs/promises'
import { loadConfig } from './config.ts'
import { createPool } from './db.ts'

async function migrate() {
  const config = loadConfig({ ...process.env, DATABASE_URL: process.env.MIGRATION_DATABASE_URL || process.env.DATABASE_URL })
  const pool = createPool(config)
  try {
    const client = await pool.connect()
    try {
      const directory = new URL('../migrations/', import.meta.url)
      const filenames = (await readdir(directory)).filter((name) => /^\d{3}_[a-z_]+\.sql$/u.test(name)).sort()
      await client.query('BEGIN')
      await client.query("SET LOCAL lock_timeout = '5s'")
      await client.query('SELECT pg_advisory_xact_lock($1)', [674228194])
      await client.query(`CREATE TABLE IF NOT EXISTS deutsch_migrations (
        name text PRIMARY KEY, checksum text NOT NULL, applied_at timestamptz NOT NULL DEFAULT now()
      )`)
      const applied = await client.query<{ name: string; checksum: string }>('SELECT name, checksum FROM deutsch_migrations')
      const checksums = new Map(applied.rows.map(({ name, checksum }) => [name, checksum]))
      const completed: string[] = []
      for (const name of filenames) {
        const sql = (await readFile(new URL(name, directory), 'utf8')).replace(/\r\n/gu, '\n')
        const checksum = createHash('sha256').update(sql).digest('hex')
        const previous = checksums.get(name)
        if (previous === checksum) continue
        if (previous) throw new Error(`Applied migration was changed: ${name}.`)
        try {
          await client.query(sql)
          await client.query('INSERT INTO deutsch_migrations (name, checksum) VALUES ($1, $2)', [name, checksum])
        } catch (error) {
          const code = error instanceof Error && 'code' in error ? error.code : 'unknown'
          throw new Error(`Migration failed: ${name} (PostgreSQL code ${code}).`)
        }
        completed.push(name)
      }
      await client.query('COMMIT')
      console.log(completed.length ? `Applied: ${completed.join(', ')}.` : 'No pending migrations.')
    } finally {
      // Discard the connection even if a failed migration left a transaction open.
      client.release(true)
    }
  } finally {
    await pool.end()
  }
}

try { await migrate() } catch (error) {
  console.error(error instanceof Error && /^(Invalid or missing environment settings:|Applied migration was changed:|Migration failed:)/u.test(error.message)
    ? error.message
    : 'Could not migrate PostgreSQL. Verify the connection, TLS, and schema permissions.')
  process.exitCode = 1
}
