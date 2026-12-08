<script setup lang="ts">
import { computed } from 'vue'
import type { Answer, Question } from '../training'

const props = defineProps<{ question: Question; answer: Answer }>()
const answerLanguage = computed(() => props.question.exercise === 'de-ua' ? 'uk' : 'de')
const comparison = computed(() => {
  const actual = Array.from(props.answer.value.normalize('NFC').trim().replace(/\s+/gu, ' '))
  const expected = Array.from(props.answer.expected)
  let start = 0
  let end = 0
  while (start < Math.min(actual.length, expected.length) && actual[start] === expected[start]) start++
  while (end < Math.min(actual.length, expected.length) - start && actual[actual.length - 1 - end] === expected[expected.length - 1 - end]) end++
  return {
    prefix: actual.slice(0, start).join(''),
    error: actual.slice(start, actual.length - end).join(''),
    correction: expected.slice(start, expected.length - end).join(''),
    suffix: actual.slice(actual.length - end).join(''),
  }
})
</script>

<template>
  <div class="training-feedback" role="status">
    <h3>{{ answer.outcome === 'correct' ? 'Правильно!' : answer.outcome === 'skipped' ? 'Пропущено' : 'Потрібно ще потренуватися' }}</h3>
    <p>Правильна відповідь: <strong :lang="answerLanguage">{{ answer.expected }}</strong></p>
    <template v-if="answer.outcome === 'incorrect'">
      <p>Ваша відповідь:
        <span v-if="question.options" :lang="answerLanguage">{{ answer.value }}</span>
        <span v-else lang="de">{{ comparison.prefix }}<del v-if="comparison.error">{{ comparison.error }}</del><ins v-if="comparison.correction">{{ comparison.correction }}</ins>{{ comparison.suffix }}</span>
      </p>
      <p v-if="answer.hint" class="muted">{{ answer.hint }}</p>
    </template>
    <p v-if="question.explanation && question.exercise !== 'grammar'" class="muted">{{ question.explanation }}</p>
    <p v-if="question.exercise === 'listening' || question.exercise === 'ua-de' || question.exercise === 'writing'" class="muted">{{ question.translation }}</p>
    <div v-if="question.example || question.exampleTranslation" class="training-example">
      <p v-if="question.example" lang="de">{{ question.example }}</p>
      <p v-if="question.exampleTranslation" class="muted">{{ question.exampleTranslation }}</p>
    </div>
  </div>
</template>
