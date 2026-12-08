import { liveQuery } from 'dexie'
import { defineStore } from 'pinia'
import { computed, onScopeDispose, ref, watch } from 'vue'
import { defaultNewLimit, localDatabase } from './database'
import { buildQueue, intervals, localDay } from './spacedRepetition'

type Theme = 'system' | 'light' | 'dark'

async function loadStudy(db: (typeof localDatabase)['value']) {
  return db.transaction('r', [db.words, db.reviews, db.sessions, db.activity, db.studySettings], async () => ({
    words: await db.words.toArray(),
    reviews: new Map((await db.reviews.toArray()).map((review) => [review.id, review])),
    session: await db.sessions.get('active'),
    activity: await db.activity.get(localDay(Date.now())),
    newLimit: (await db.studySettings.get('newLimit'))?.value ?? defaultNewLimit,
  }))
}

export const useStudy = defineStore('study', () => {
  const data = ref<Awaited<ReturnType<typeof loadStudy>>>()
  const now = ref(Date.now())
  const day = computed(() => localDay(now.value))
  const loading = ref(true)
  const storageError = ref(false)
  const words = computed(() => data.value?.words ?? [])
  const reviews = computed(() => data.value?.reviews ?? new Map())
  const session = computed(() => data.value?.session)
  const activity = computed(() => data.value?.activity?.day === day.value ? data.value.activity : undefined)
  const newLimit = computed(() => data.value?.newLimit ?? defaultNewLimit)
  const introduced = computed(() => activity.value?.introduced ?? 0)
  const availableNew = computed(() => Math.max(0, newLimit.value - introduced.value))
  const todayCount = computed(() => activity.value?.answers ?? 0)
  const learnedCount = computed(() => [...reviews.value.values()].filter(({ stage }) => stage === intervals.length - 1).length)
  const queue = computed(() => buildQueue(words.value, reviews.value, now.value, availableNew.value))
  const dailyWords = computed(() => [...queue.value.overdue, ...queue.value.dueToday, ...queue.value.fresh])

  watch([day, localDatabase], ([, db], previous, onCleanup) => {
    if (previous?.[1] !== db) {
      data.value = undefined
      loading.value = true
      storageError.value = false
    }
    const subscription = liveQuery(() => loadStudy(db)).subscribe({
      next(snapshot) {
        data.value = snapshot
        loading.value = false
      },
      error() {
        storageError.value = true
        loading.value = false
      },
    })
    onCleanup(() => subscription.unsubscribe())
  }, { immediate: true, flush: 'sync' })
  const updateClock = () => { now.value = Date.now() }
  const clock = window.setInterval(updateClock, 1000)
  window.addEventListener('focus', updateClock)
  document.addEventListener('visibilitychange', updateClock)
  onScopeDispose(() => {
    window.clearInterval(clock)
    window.removeEventListener('focus', updateClock)
    document.removeEventListener('visibilitychange', updateClock)
  })

  return { words, dailyWords, reviews, session, queue, now, newLimit, introduced, availableNew, todayCount, learnedCount, loading, storageError }
})

export const usePreferences = defineStore('preferences', () => {
  const preferenceKey = () => localDatabase.value.name === 'deutsch' ? 'deutsch-theme' : `deutsch-theme:${localDatabase.value.name}`
  function readTheme(): Theme {
    const saved = localStorage.getItem(preferenceKey())
    return saved === 'light' || saved === 'dark' ? saved : 'system'
  }
  const theme = ref<Theme>(readTheme())
  const media = window.matchMedia('(prefers-color-scheme: dark)')
  const systemDark = ref(media.matches)
  media.addEventListener('change', (event) => { systemDark.value = event.matches })
  watch(localDatabase, () => { theme.value = readTheme() }, { flush: 'sync' })

  watch([theme, systemDark], () => {
    const dark = theme.value === 'dark' || (theme.value === 'system' && systemDark.value)
    document.documentElement.dataset.theme = dark ? 'dark' : 'light'
    document.querySelector('meta[name="theme-color"]')?.setAttribute('content', dark ? '#151a16' : '#f7f8f2')
    localStorage.setItem('deutsch-theme', theme.value)
  }, { immediate: true, flush: 'sync' })

  return { theme }
})
