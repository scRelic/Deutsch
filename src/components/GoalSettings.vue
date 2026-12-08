<script setup lang="ts">
import { reactive, ref, watch } from 'vue'
import { useAnalytics } from '../analyticsStore'
import { saveLearningGoals } from '../database'
import { defaultGoals, goalFields, type LearningGoals } from '../learningGoals'

const analytics = useAnalytics()
const draft = reactive<Record<keyof LearningGoals, number | ''>>({ ...defaultGoals })
const status = ref('')
const error = ref('')
const saving = ref(false)
watch(() => goalFields.map(({ key }) => analytics.goals[key]).join(','), () => {
  Object.assign(draft, analytics.goals)
}, { immediate: true })

async function save() {
  if (saving.value) return
  saving.value = true
  status.value = ''
  error.value = ''
  try {
    const { newWords, reviews, minutes } = draft
    if (newWords === '' || reviews === '' || minutes === '') throw new Error()
    await saveLearningGoals({ newWords, reviews, minutes })
    status.value = 'Щоденні цілі збережено.'
  } catch {
    error.value = 'Не вдалося зберегти цілі. Перевірте числа та спробуйте ще раз.'
  } finally {
    saving.value = false
  }
}
</script>

<template>
  <form class="panel study-panel settings-study" @submit.prevent="save">
    <h2>Щоденні цілі</h2>
    <p class="muted">Вкажіть 0, щоб вимкнути ціль. Цілі не змінюють ліміт нових слів.</p>
    <label v-for="field in goalFields" :key="field.key" class="study-field">{{ field.label }}
      <input v-model.number="draft[field.key]" type="number" min="0" :max="field.max" step="1" required />
    </label>
    <button class="button button-primary" :disabled="saving || analytics.storageError">Зберегти цілі</button>
    <p v-if="status" class="muted" role="status">{{ status }}</p>
    <p v-if="error" class="form-error" role="alert">{{ error }}</p>
  </form>
</template>
