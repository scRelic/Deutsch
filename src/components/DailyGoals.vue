<script setup lang="ts">
import { computed } from 'vue'
import { useAnalytics } from '../analyticsStore'
import { goalFields } from '../learningGoals'
import ProgressBar from './ProgressBar.vue'

const analytics = useAnalytics()
const rows = computed(() => {
  const { newWords, reviews, milliseconds } = analytics.todayStats
  const progress = { newWords, reviews, minutes: Math.floor(milliseconds / 60_000) }
  return goalFields.map(({ key, label }) => ({ label, value: progress[key], goal: analytics.goals[key] }))
})
</script>

<template>
  <div class="goal-grid">
    <div v-for="row in rows" :key="row.label" class="goal-item">
      <div class="flex flex-wrap items-baseline justify-between gap-1">
        <p>{{ row.label }}</p>
        <p class="score"><strong>{{ row.value }}</strong><span v-if="row.goal"> / {{ row.goal }}</span></p>
      </div>
      <ProgressBar v-if="row.goal" :value="row.value" :max="row.goal" :label="row.label" />
      <p v-else class="muted">Ціль вимкнено</p>
    </div>
  </div>
</template>
