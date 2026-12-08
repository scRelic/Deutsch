<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import { scheduleWord } from '../database'
import { localDateTime } from '../spacedRepetition'
import { useStudy } from '../stores'

const props = defineProps<{ id: number }>()
const study = useStudy()
const review = computed(() => study.reviews.get(props.id))
const date = ref('')
const error = ref('')
const status = ref('')
const saving = ref(false)
watch(() => review.value?.nextAt, (value) => {
  date.value = value === undefined ? '' : localDateTime(value)
}, { immediate: true })

async function save() {
  if (saving.value) return
  const timestamp = new Date(date.value).getTime()
  error.value = ''
  status.value = ''
  if (!Number.isFinite(timestamp) || localDateTime(timestamp) !== date.value) {
    error.value = 'Вкажіть дійсну місцеву дату й час.'
    return
  }
  saving.value = true
  try {
    await scheduleWord(props.id, timestamp)
    status.value = 'Дату повторення збережено.'
  } catch {
    error.value = 'Не вдалося зберегти дату повторення.'
  } finally {
    saving.value = false
  }
}
</script>

<template>
  <form class="review-schedule" @submit.prevent="save">
    <label class="study-field">Дата й час наступного повторення
      <input v-model="date" type="datetime-local" required />
    </label>
    <button class="button button-outline" :disabled="saving">Призначити повторення</button>
    <p v-if="status" role="status">{{ status }}</p>
    <p v-if="error" role="alert" class="form-error">{{ error }}</p>
  </form>
</template>
