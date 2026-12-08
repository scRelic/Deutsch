import { liveQuery } from 'dexie'
import { defineStore } from 'pinia'
import { onScopeDispose, ref, watch } from 'vue'
import { apiOrigin } from './authClient'
import { useAuth } from './authStore'
import { getDatabase, guestDatabase, type DeutschDatabase } from './database'
import { decideGuestImport, recordExchange } from './syncLocal'
import type { Operation, Receipt, ServerRecord } from './syncTypes'

async function request<T>(path: string, signal: AbortSignal, body?: unknown): Promise<T> {
  const controller = new AbortController()
  const abort = () => controller.abort()
  if (signal.aborted) abort()
  signal.addEventListener('abort', abort, { once: true })
  const timeout = window.setTimeout(abort, 15_000)
  try {
    const response = await fetch(new URL(`/api/sync/${path}`, apiOrigin), {
      credentials: 'include', cache: 'no-store', signal: controller.signal,
      ...(body === undefined ? {} : { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) }),
    })
    if (!response.ok) throw new Error(`HTTP ${response.status}`)
    return await response.json() as T
  } finally {
    window.clearTimeout(timeout)
    signal.removeEventListener('abort', abort)
  }
}

function batch(accountId: string, operations: Operation[]) {
  const result = []
  let bytes = 1024
  for (const { seq: _seq, key: _key, ...operation } of operations) {
    bytes += new TextEncoder().encode(JSON.stringify(operation)).byteLength + 1
    if (bytes > 1_900_000 && result.length) break
    result.push(operation)
  }
  return { accountId, operations: result }
}

export const useSync = defineStore('sync', () => {
  const auth = useAuth()
  const status = ref<'idle' | 'syncing' | 'offline' | 'retry'>('idle')
  const pending = ref(0)
  const conflicts = ref(0)
  const lastSuccess = ref<number>()
  const offerImport = ref(false)
  const importBusy = ref(false)
  const importError = ref('')
  let active: { accountId: string; db: DeutschDatabase; controller: AbortController } | undefined
  let running: typeof active
  let timer: number | undefined
  let failures = 0

  function clearTimer() {
    window.clearTimeout(timer)
    timer = undefined
  }

  async function synchronize(force = false) {
    const target = active
    if (!target || running === target) return
    if (!auth.online) {
      status.value = 'offline'
      return
    }
    if (timer !== undefined && !force) return
    clearTimer()
    const { accountId, db, controller: { signal } } = target
    const stillCurrent = () => active === target && !signal.aborted && getDatabase() === db && auth.user?.id === accountId
    running = target
    status.value = 'syncing'
    try {
      let dirty = true
      while (dirty && stillCurrent()) {
        const operations = await db.outbox.limit(25).toArray()
        if (!operations.length) break
        if (!stillCurrent()) return
        const { receipts } = await request<{ receipts: Receipt[] }>('push', signal, batch(accountId, operations))
        if (!stillCurrent()) return
        await recordExchange(db, [], receipts)
        dirty = receipts.length > 0
      }
      let more = true
      while (more && stillCurrent()) {
        const cursor = (await db.syncState.get('state'))?.cursor ?? 0
        if (!stillCurrent()) return
        const query = new URLSearchParams({ accountId, cursor: String(cursor) })
        const result = await request<{ records: ServerRecord[]; cursor: number; more: boolean }>(`pull?${query}`, signal)
        if (!stillCurrent()) return
        more = result.more
        await recordExchange(db, result.records, [], result.cursor, !more)
      }
      if (stillCurrent()) {
        failures = 0
        status.value = auth.online ? 'idle' : 'offline'
      }
    } catch {
      if (!stillCurrent()) return
      status.value = auth.online ? 'retry' : 'offline'
      if (auth.online) {
        const delay = Math.min(60_000, (1000 + Math.random() * 250) * 2 ** Math.min(failures++, 6))
        timer = window.setTimeout(() => { timer = undefined; void synchronize() }, delay)
      }
    } finally {
      if (running === target) running = undefined
      if (stillCurrent() && status.value === 'idle' && pending.value) void synchronize()
    }
  }

  async function chooseImport(shouldImport: boolean) {
    const target = active
    if (!target || importBusy.value) return
    importBusy.value = true
    importError.value = ''
    try {
      await decideGuestImport(target.db, guestDatabase, shouldImport)
      if (active === target) {
        offerImport.value = false
        void synchronize(true)
      }
    } catch {
      if (active === target) importError.value = 'Не вдалося перенести дані гостя. Спробуйте ще раз.'
    } finally {
      if (active === target) importBusy.value = false
    }
  }

  async function downloadConflicts() {
    const target = active
    if (!target) return
    const records = await target.db.syncConflicts.toArray()
    if (active !== target) return
    const url = URL.createObjectURL(new Blob([JSON.stringify(records, null, 2)], { type: 'application/json' }))
    const link = document.createElement('a')
    link.href = url
    link.download = 'deutsch-conflicts.json'
    link.click()
    window.setTimeout(() => URL.revokeObjectURL(url), 1000)
  }

  watch([() => auth.user?.id, () => auth.offlineAccount], ([accountId, offlineAccount], _, onCleanup) => {
    active?.controller.abort()
    active = undefined
    clearTimer()
    failures = 0
    pending.value = conflicts.value = 0
    lastSuccess.value = undefined
    offerImport.value = importBusy.value = false
    importError.value = ''
    status.value = 'idle'
    if (!accountId && !offlineAccount) return
    const db = getDatabase()
    if (!accountId) {
      status.value = 'offline'
      const subscription = liveQuery(() => db.syncState.get('state')).subscribe({
        next(state) { lastSuccess.value = state?.lastSuccess },
        error() { /* Sync remains unavailable until the account is verified. */ },
      })
      onCleanup(() => subscription.unsubscribe())
      return
    }
    const target = { accountId, db, controller: new AbortController() }
    active = target
    const subscription = liveQuery(async () => ({
      pending: await db.outbox.count(), conflicts: await db.syncConflicts.count(),
      state: await db.syncState.get('state'),
    })).subscribe({
      next(snapshot) {
        if (active !== target) return
        pending.value = snapshot.pending
        conflicts.value = snapshot.conflicts
        lastSuccess.value = snapshot.state?.lastSuccess
        offerImport.value = !snapshot.state?.guestDecision
        if (pending.value) void synchronize()
      },
      error() { if (active === target) status.value = 'retry' },
    })
    onCleanup(() => subscription.unsubscribe())
    void synchronize()
  }, { immediate: true, flush: 'sync' })

  watch(() => auth.online, (online) => {
    if (!active) return
    if (online) void synchronize(true)
    else {
      clearTimer()
      status.value = 'offline'
    }
  })
  const onReturn = () => { if (!document.hidden) void synchronize() }
  document.addEventListener('visibilitychange', onReturn)
  window.addEventListener('focus', onReturn)
  const polling = window.setInterval(onReturn, 30_000)
  onScopeDispose(() => {
    active?.controller.abort()
    clearTimer()
    window.clearInterval(polling)
    document.removeEventListener('visibilitychange', onReturn)
    window.removeEventListener('focus', onReturn)
  })
  return { status, pending, lastSuccess, conflicts, offerImport, importBusy, importError, chooseImport, downloadConflicts, synchronize }
})
