import 'dotenv/config'
import { createApp } from './app.ts'
import { loadConfig } from './config.ts'
import { createPool } from './db.ts'

function main() {
  const config = loadConfig()
  const pool = createPool(config)
  const server = createApp(config, pool).listen(config.PORT, config.HOST, () => {
    console.log(`Deutsch API listening on ${config.HOST}:${config.PORT}.`)
  })
  server.on('error', () => {
    console.error('Deutsch API could not bind to its configured address.')
    process.exitCode = 1
    void pool.end()
  })
  const stop = () => server.close(() => { void pool.end() })
  process.once('SIGINT', stop)
  process.once('SIGTERM', stop)
}

try { main() } catch (error) {
  console.error(error instanceof Error ? error.message : 'Deutsch API failed to start.')
  process.exitCode = 1
}
