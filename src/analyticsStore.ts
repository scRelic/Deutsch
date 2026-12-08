import { liveQuery } from 'dexie'
import { defineStore } from 'pinia'
import { computed, shallowRef, watch } from 'vue'
import { dayNumber, emptyDay, reviewForecast, summarizeLearning } from './analytics'
import { localDatabase, type DeutschDatabase } from './database'
import { defaultGoals } from './learningGoals'
import { useStudy } from './stores'
import { overlay } from './syncLocal'

function snapshot(db: DeutschDatabase) {
  return db.transaction('r', [db.outbox, db.syncRecords, db.dailyGoals, db.trainingSessions], async () => ({
    changes: overlay(await db.syncRecords.toArray(), await db.outbox.toArray()),
    goals: (await db.dailyGoals.get('daily'))?.value ?? defaultGoals,
    session: await db.trainingSessions.get('active'),
  }))
}

export const useAnalytics = defineStore('analytics', () => {
  const study = useStudy()
  const data = shallowRef<Awaited<ReturnType<typeof snapshot>>>()
  const storageError = shallowRef(false)
  watch(localDatabase, (db, _, onCleanup) => {
    data.value = undefined
    storageError.value = false
    const subscription = liveQuery(() => snapshot(db)).subscribe({
      next(value) { data.value = value },
      error() { storageError.value = true },
    })
    onCleanup(() => subscription.unsubscribe())
  }, { immediate: true, flush: 'sync' })

  const today = computed(() => dayNumber(study.now))
  const timezone = computed(() => new Date(study.now).getTimezoneOffset())
  // Use the clock at the time the underlying events or local date change.
  const summary = computed(() => {
    void today.value
    void timezone.value
    return summarizeLearning(data.value?.changes ?? [], study.words, data.value?.session, Date.now())
  })
  const todayStats = computed(() => summary.value.days.get(today.value) ?? emptyDay())
  const forecast = computed(() => reviewForecast(study.reviews, today.value))
  const goals = computed(() => data.value?.goals ?? defaultGoals)
  return { today, summary, todayStats, forecast, goals, storageError }
})
