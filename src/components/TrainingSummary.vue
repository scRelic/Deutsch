<script setup lang="ts">
import { computed } from 'vue'
import { trainingStats, type TrainingResult } from '../training'

const props = defineProps<{ result: TrainingResult }>()
const stats = computed(() => trainingStats(props.result.answers))
const mistakes = computed(() => props.result.answers.flatMap((answer, index) =>
  answer.outcome === 'incorrect' ? [{ answer, question: props.result.questions[index] }] : []))
const time = computed(() => {
  const seconds = Math.floor((props.result.finishedAt - props.result.startedAt) / 1000)
  return `${Math.floor(seconds / 60)} хв ${seconds % 60} с`
})
</script>

<template>
  <h2>Підсумки тренування</h2>
  <dl class="study-metrics">
    <div><dt>Точність</dt><dd>{{ stats.accuracy === null ? '—' : `${stats.accuracy}%` }}</dd></div>
    <div><dt>Час від початку</dt><dd>{{ time }}</dd></div>
    <div><dt>Помилки</dt><dd>{{ stats.errors }}</dd></div>
    <div><dt>Правильно / пропущено</dt><dd>{{ stats.correct }} / {{ stats.skipped }}</dd></div>
  </dl>
  <ul v-if="mistakes.length" class="training-mistakes">
    <li v-for="{ answer, question } in mistakes" :key="question.wordId">
      <strong :lang="question.exercise === 'de-ua' ? 'uk' : 'de'">{{ answer.expected }}</strong>
      <p class="muted">Ваша відповідь: {{ answer.value }}</p>
      <p v-if="answer.hint" class="muted">{{ answer.hint }}</p>
    </li>
  </ul>
</template>
