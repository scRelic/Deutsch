import pg, { type PoolClient } from 'pg'
import type { Config } from './config.ts'

export function createPool(config: Pick<Config, 'DATABASE_URL'>) {
  const binding = new URL(config.DATABASE_URL).searchParams.get('channel_binding')
  const pool = new pg.Pool({
    connectionString: config.DATABASE_URL,
    enableChannelBinding: binding === 'require' || binding === 'prefer',
    max: 10,
    connectionTimeoutMillis: 5000,
    query_timeout: 10000,
  })
  pool.on('error', () => console.error('An idle PostgreSQL connection failed.'))
  return pool
}

export async function asUser<T>(pool: pg.Pool, userId: string, operation: (client: PoolClient) => Promise<T>) {
  const client = await pool.connect()
  let releaseError: Error | undefined
  try {
    await client.query('BEGIN')
    await client.query("SET LOCAL statement_timeout = '8s'")
    await client.query("SELECT set_config('deutsch.user_id', $1, true)", [userId])
    const result = await operation(client)
    await client.query('COMMIT')
    return result
  } catch (error) {
    try { await client.query('ROLLBACK') } catch { releaseError = new Error('Failed to reset database transaction') }
    throw error
  } finally {
    client.release(releaseError)
  }
}
