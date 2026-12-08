<script setup lang="ts">
import { Monitor, Moon, Sun } from 'lucide-vue-next'
import { ref, watch } from 'vue'
import { setNewLimit } from '../database'
import { usePreferences, useStudy } from '../stores'
import WordPackSettings from '../components/WordPackSettings.vue'
import AccountSettings from '../components/AccountSettings.vue'
import SyncSettings from '../components/SyncSettings.vue'
import GoalSettings from '../components/GoalSettings.vue'

const preferences = usePreferences()
const study = useStudy()
const limit = ref<number | ''>(study.newLimit)
const status = ref('')
const error = ref('')
const saving = ref(false)
watch(() => study.newLimit, (value) => { limit.value = value })

async function saveLimit() {
  if (saving.value || limit.value === '') return
  saving.value = true
  status.value = ''
  error.value = ''
  try {
    await setNewLimit(limit.value)
    status.value = 'Денний ліміт збережено.'
  } catch {
    error.value = 'Не вдалося зберегти денний ліміт.'
  } finally {
    saving.value = false
  }
}
const themes = [
  { value: 'system', label: 'Як у системі', icon: Monitor },
  { value: 'light', label: 'Світла', icon: Sun },
  { value: 'dark', label: 'Темна', icon: Moon },
] as const
</script>

<template>
  <h1 class="page-title">Налаштування</h1>
  <AccountSettings />
  <SyncSettings />
  <fieldset class="panel settings-panel">
    <legend>Тема оформлення</legend>
    <label v-for="theme in themes" :key="theme.value" class="theme-option">
      <component :is="theme.icon" :size="20" />
      <span class="flex-1">{{ theme.label }}</span>
      <input v-model="preferences.theme" type="radio" name="theme" :value="theme.value" />
    </label>
  </fieldset>
  <form class="panel study-panel settings-study" @submit.prevent="saveLimit">
    <h2>Навчання</h2>
    <label class="study-field">Денний ліміт нових слів
      <input v-model.number="limit" type="number" min="0" max="100" step="1" required />
    </label>
    <button class="button button-primary" :disabled="saving || study.loading || study.storageError">Зберегти ліміт</button>
    <p v-if="status" class="muted" role="status">{{ status }}</p>
    <p v-if="error" class="form-error" role="alert">{{ error }}</p>
  </form>
  <GoalSettings />
  <WordPackSettings />
</template>
