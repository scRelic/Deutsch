import { onBeforeUnmount, watch } from 'vue'
import { getDatabase } from './database'
import { enqueue } from './syncLocal'
import { operationId } from './syncTypes'

const idleLimit = 45_000
const sampleInterval = 10_000

export function useLearningTime(enabled: () => boolean) {
  const db = getDatabase()
  let started: { monotonic: number; wall: number } | undefined
  let interacted = -Infinity

  function checkpoint() {
    if (!started) return
    const now = performance.now()
    const elapsed = Math.floor(Math.min(now, interacted + idleLimit) - started.monotonic)
    if (elapsed < 250) return
    const start = started.wall
    const end = start + Math.min(elapsed, 20_000)
    started = { wall: start + elapsed, monotonic: started.monotonic + elapsed }
    void db.transaction('rw', [db.outbox, db.syncRecords], () =>
      enqueue(db, { kind: 'learningTime', id: operationId(), value: { start, end } }),
    ).catch(() => undefined)
  }

  function stop() {
    checkpoint()
    started = undefined
    interacted = -Infinity
  }

  function interact(event: Event) {
    if (!event.isTrusted || !enabled() || document.visibilityState !== 'visible' || !document.hasFocus()) return
    const now = performance.now()
    checkpoint()
    if (!started || now - interacted >= idleLimit) started = { monotonic: now, wall: Date.now() }
    interacted = now
  }

  const timer = window.setInterval(checkpoint, sampleInterval)
  window.addEventListener('pointerdown', interact)
  window.addEventListener('keydown', interact)
  window.addEventListener('blur', stop)
  window.addEventListener('pagehide', stop)
  document.addEventListener('visibilitychange', stop)
  watch(enabled, (active) => { if (!active) stop() }, { flush: 'sync' })
  onBeforeUnmount(() => {
    stop()
    window.clearInterval(timer)
    window.removeEventListener('pointerdown', interact)
    window.removeEventListener('keydown', interact)
    window.removeEventListener('blur', stop)
    window.removeEventListener('pagehide', stop)
    document.removeEventListener('visibilitychange', stop)
  })
}
