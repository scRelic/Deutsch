import { defineStore } from 'pinia'
import { onScopeDispose, ref } from 'vue'
import { authClient } from './authClient'
import { selectLocalAccount } from './database'
import { operationId } from './syncTypes'

const sessionMarkerKey = 'deutsch-session-change'
const offlineWorkspaceKey = 'deutsch-offline-workspace'

interface User {
  id: string
  name: string
  email: string
  emailVerified: boolean
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null
}

function readUser(data: unknown): User | null {
  if (!isRecord(data) || !isRecord(data.user)) return null
  const { id, name, email, emailVerified } = data.user
  if (typeof id !== 'string' || !id || typeof name !== 'string' || typeof email !== 'string' || typeof emailVerified !== 'boolean') return null
  return { id, name, email, emailVerified }
}

type Action = 'signIn' | 'signUp' | 'signOut' | 'restore'

function errorText(error: unknown, action: Action) {
  if (!navigator.onLine) return 'Немає з’єднання з інтернетом.'
  const status = isRecord(error) ? error.status : undefined
  if (status === 429) return 'Забагато спроб. Зачекайте й спробуйте ще раз.'
  if (status === 403 && action !== 'signIn') return 'Сервер відхилив запит. Спробуйте ще раз.'
  if (action === 'signIn' && (status === 400 || status === 401 || status === 403)) return 'Перевірте електронну пошту й пароль.'
  if (action === 'signUp' && status === 400) return 'Перевірте ім’я, електронну пошту та пароль.'
  if (action === 'signUp' && (status === 409 || status === 422)) return 'Не вдалося створити обліковий запис. Якщо ви вже зареєстровані, увійдіть.'
  if (action === 'signOut') return 'Не вдалося вийти. Перевірте з’єднання та спробуйте ще раз.'
  return 'Сервер авторизації недоступний. Спробуйте ще раз.'
}

export const useAuth = defineStore('auth', () => {
  const user = ref<User | null>(null)
  const offlineAccount = ref(false)
  const checking = ref(true)
  const busy = ref(false)
  const online = ref(navigator.onLine)
  const error = ref('')
  const sessionWarning = ref('')
  let generation = 0
  let checkedAt = 0
  let recheck = false
  let explicitGuest = false

  function applyUser(next: User | null) {
    selectLocalAccount(next?.id)
    user.value = next
    offlineAccount.value = false
  }

  function rememberWorkspace(next: User | null) {
    if (!next) {
      sessionStorage.removeItem(offlineWorkspaceKey)
      return
    }
    let marker = localStorage.getItem(sessionMarkerKey)
    if (!marker) {
      marker = operationId()
      localStorage.setItem(sessionMarkerKey, marker)
    }
    sessionStorage.setItem(offlineWorkspaceKey, JSON.stringify({ id: next.id, marker }))
  }

  function restoreLocalWorkspace() {
    if (user.value) return
    try {
      const saved = JSON.parse(sessionStorage.getItem(offlineWorkspaceKey) ?? 'null')
      if (!isRecord(saved) || typeof saved.id !== 'string' || typeof saved.marker !== 'string'
        || saved.marker !== localStorage.getItem(sessionMarkerKey)) return
      selectLocalAccount(saved.id)
      offlineAccount.value = true
    } catch { /* Local workspace stays in guest mode if storage is unavailable. */ }
  }

  async function restore(lock = false) {
    if (busy.value) {
      recheck ||= lock
      return
    }
    if (explicitGuest) return
    if (lock) {
      checking.value = true
      applyUser(null)
    }
    const request = ++generation
    checkedAt = Date.now()
    sessionWarning.value = ''
    try {
      if (!online.value) throw new Error('offline')
      const { data, error: failure } = await authClient.getSession()
      if (request !== generation) return
      if (failure?.status === 401) {
        applyUser(null)
        rememberWorkspace(null)
      }
      else if (failure) throw failure
      else {
        const restored = readUser(data)
        if (data !== null && !restored) throw new Error('Invalid profile')
        applyUser(restored)
        rememberWorkspace(restored)
      }
    } catch (reason) {
      if (request === generation) {
        restoreLocalWorkspace()
        sessionWarning.value = errorText(reason, 'restore')
      }
    } finally {
      if (request === generation) checking.value = false
    }
  }

  async function authenticate(action: Exclude<Action, 'restore'>, request: () => Promise<{ data: unknown; error: unknown }>) {
    if (busy.value || checking.value) return false
    generation++
    busy.value = true
    error.value = ''
    try {
      if (!online.value) throw new Error('offline')
      const { data, error: failure } = await request()
      if (failure) {
        if (!(action === 'signOut' && isRecord(failure) && failure.status === 401)) throw failure
      }
      const profile = action === 'signOut' ? null : readUser(data)
      if (action !== 'signOut' && !profile) throw new Error('Missing profile')
      if (profile) {
        const session = await authClient.getSession()
        if (session.error && session.error.status !== 401) throw session.error
        if (readUser(session.data)?.id !== profile.id) {
          error.value = 'Не вдалося підтвердити сеанс. Перевірте, чи браузер дозволяє файли cookie для Deutsch.'
          return false
        }
      }
      explicitGuest = false
      checkedAt = Date.now()
      sessionWarning.value = ''
      applyUser(profile)
      localStorage.setItem(sessionMarkerKey, operationId())
      rememberWorkspace(profile)
      return true
    } catch (reason) {
      error.value = errorText(reason, action)
      return false
    } finally {
      busy.value = false
      if (recheck) {
        recheck = false
        void restore(true)
      }
    }
  }

  function continueAsGuest() {
    if (user.value) return
    generation++
    explicitGuest = true
    rememberWorkspace(null)
    checking.value = false
    error.value = ''
    sessionWarning.value = ''
    applyUser(null)
  }

  function networkChanged() {
    online.value = navigator.onLine
    if (online.value) void restore()
  }

  function onFocus() {
    if (online.value && Date.now() - checkedAt >= 30_000) void restore()
  }

  function sessionChanged(event: StorageEvent) {
    if (event.key === sessionMarkerKey) void restore(true)
  }

  const offlineRecovery = window.setInterval(() => {
    if (offlineAccount.value && online.value && !document.hidden && Date.now() - checkedAt >= 15_000) {
      void restore()
    }
  }, 15_000)

  window.addEventListener('storage', sessionChanged)
  window.addEventListener('online', networkChanged)
  window.addEventListener('offline', networkChanged)
  window.addEventListener('focus', onFocus)
  onScopeDispose(() => {
    window.clearInterval(offlineRecovery)
    window.removeEventListener('storage', sessionChanged)
    window.removeEventListener('online', networkChanged)
    window.removeEventListener('offline', networkChanged)
    window.removeEventListener('focus', onFocus)
  })
  void restore()

  return {
    user, offlineAccount, checking, busy, online, error, sessionWarning, continueAsGuest,
    retrySession: () => { explicitGuest = false; return restore(true) },
    signIn: (email: string, password: string) => authenticate('signIn', () => authClient.signIn.email({ email, password })),
    signUp: (name: string, email: string, password: string) => authenticate('signUp', () => authClient.signUp.email({ name, email, password })),
    signOut: () => authenticate('signOut', () => authClient.signOut()),
  }
})
