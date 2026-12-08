<script setup lang="ts">
import { Download, Pencil, Plus, Search, Trash2, Upload, Volume2 } from 'lucide-vue-next'
import { computed, ref } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { categories, germanLabel, levels, normalizeText, parseImport, topics, wordCount, type Word } from '../data'
import { packAttribution, wordSource, wordTopic } from '../wordPacks'
import { getDatabase, deleteWord, importWords } from '../database'
import { useStudy } from '../stores'
import WordDetails from '../components/WordDetails.vue'
import WordEditor from '../components/WordEditor.vue'
import WordList from '../components/WordList.vue'
import { useGermanSpeech } from '../speech'
import ReviewSchedule from '../components/ReviewSchedule.vue'

const route = useRoute()
const router = useRouter()
const db = getDatabase()
const study = useStudy()
const search = ref('')
const level = ref('')
const sort = ref('alphabetical')
const editor = ref<{ word?: Word }>()
const fileInput = ref<HTMLInputElement>()
const status = ref('')
const error = ref('')
const importing = ref(false)
const speechWord = ref<number>()
const { speak, error: speechError } = useGermanSpeech()
const collator = new Intl.Collator('de')
const selected = computed(() => categories.find(({ id }) => id === route.query.category)?.id)
const selectedTopic = computed(() => topics.find(({ id }) => id === route.query.topic)?.id)
const filtered = computed(() => {
  const query = normalizeText(search.value)
  return study.words.filter((word) => (!selected.value || selected.value === word.category)
    && (!selectedTopic.value || selectedTopic.value === wordTopic(word))
    && (!level.value || level.value === word.level)
    && [germanLabel(word), word.ukrainian, word.example, word.exampleTranslation].some((value) => normalizeText(value).includes(query)))
    .sort((a, b) => {
      const byName = collator.compare(a.german, b.german)
      if (sort.value === 'newest') return b.createdAt.localeCompare(a.createdAt) || b.id - a.id
      if (sort.value === 'oldest') return a.createdAt.localeCompare(b.createdAt) || a.id - b.id
      if (sort.value === 'reverse') return -byName
      return byName
    })
})

function chooseFilter(filter: 'category' | 'topic', event: Event) {
  const value = (event.target as HTMLSelectElement).value
  void router.replace({ query: { ...route.query, [filter]: value || undefined } })
}

async function remove(word: Word) {
  if (!window.confirm(`Видалити «${germanLabel(word)}» зі словника?`)) return
  error.value = ''
  status.value = ''
  try {
    await deleteWord(word.id)
    status.value = 'Слово видалено.'
  } catch {
    error.value = 'Не вдалося видалити слово.'
  }
}

async function loadFile(event: Event) {
  const input = event.target as HTMLInputElement
  const file = input.files?.[0]
  input.value = ''
  if (!file || importing.value) return
  importing.value = true
  status.value = ''
  error.value = ''
  try {
    const { added, skipped } = await importWords(parseImport(await file.text()), db)
    status.value = `Імпорт завершено. Додано ${added}, пропущено дублікатів ${skipped}.`
  } catch (reason) {
    error.value = reason instanceof Error ? reason.message : 'Не вдалося імпортувати словник.'
  } finally {
    importing.value = false
  }
}

async function exportFile() {
  error.value = ''
  try {
    const records = await db.words.toArray()
    if (db !== getDatabase()) return
    const words = records.map((word) => {
      const { id: _id, key: _key, packId: _packId, sourceUrl: _sourceUrl, syncId: _syncId, ...fields } = word
      const source = wordSource(word)
      return { ...fields, ...(source ? { attribution: { ...packAttribution, source } } : {}) }
    })
    const blob = new Blob([JSON.stringify({ version: 1, words }, null, 2)], { type: 'application/json' })
    const url = URL.createObjectURL(blob)
    const link = document.createElement('a')
    link.href = url
    link.download = 'deutsch-словник.json'
    link.click()
    window.setTimeout(() => URL.revokeObjectURL(url), 1000)
  } catch {
    error.value = 'Не вдалося експортувати словник.'
  }
}

function speakWord(word: Word) {
  speechWord.value = word.id
  speak(germanLabel(word))
}
</script>

<template>
  <div class="dictionary-heading">
    <h1 class="page-title">Словник</h1>
    <button class="button button-primary" :disabled="study.loading || study.storageError" @click="editor = {}"><Plus :size="19" /> Додати слово</button>
  </div>
  <label class="panel search-box">
    <Search :size="20" />
    <input v-model="search" type="search" placeholder="Знайти слово" aria-label="Знайти слово" />
  </label>
  <div class="dictionary-filters">
    <label>Категорія
      <select :value="selected ?? ''" @change="chooseFilter('category', $event)">
        <option value="">Усі категорії</option>
        <option v-for="category in categories" :key="category.id" :value="category.id">{{ category.name }}</option>
      </select>
    </label>
    <label>Тема
      <select :value="selectedTopic ?? ''" @change="chooseFilter('topic', $event)">
        <option value="">Усі теми</option>
        <option v-for="topic in topics" :key="topic.id" :value="topic.id">{{ topic.name }}</option>
      </select>
    </label>
    <label>Рівень
      <select v-model="level">
        <option value="">Усі рівні</option>
        <option v-for="item in levels" :key="item">{{ item }}</option>
      </select>
    </label>
    <label>Сортування
      <select v-model="sort">
        <option value="alphabetical">А–Я (за німецьким словом)</option>
        <option value="reverse">Я–А (за німецьким словом)</option>
        <option value="newest">Спочатку нові</option>
        <option value="oldest">Спочатку старі</option>
      </select>
    </label>
  </div>
  <div class="dictionary-tools">
    <p class="muted" role="status">{{ study.loading ? 'Завантаження…' : wordCount(filtered.length) }}</p>
    <div class="flex flex-wrap gap-2">
      <input ref="fileInput" type="file" accept=".json,application/json" hidden @change="loadFile" />
      <button class="button button-outline" :disabled="importing || study.loading || study.storageError" @click="fileInput?.click()"><Upload :size="16" /> Імпорт JSON</button>
      <button class="button button-outline" :disabled="study.loading || study.storageError" @click="exportFile"><Download :size="16" /> Експорт JSON</button>
    </div>
  </div>
  <p v-if="status" class="notice" role="status">{{ status }}</p>
  <p v-if="error" class="notice form-error" role="alert">{{ error }}</p>
  <WordList v-if="filtered.length" :words="filtered">
    <template #actions="{ word }">
      <div class="word-actions">
        <button class="icon-button" :aria-label="`Озвучити ${word.german}`" @click="speakWord(word)"><Volume2 :size="17" /></button>
        <button class="icon-button" :aria-label="`Редагувати ${word.german}`" @click="editor = { word }"><Pencil :size="16" /></button>
        <button class="icon-button" :aria-label="`Видалити ${word.german}`" @click="remove(word)"><Trash2 :size="16" /></button>
      </div>
    </template>
    <template #details="{ word }">
      <p v-if="speechWord === word.id && speechError" class="form-error" role="alert">{{ speechError }}</p>
      <WordDetails :word="word"><ReviewSchedule :id="word.id" /></WordDetails>
    </template>
  </WordList>
  <p v-else-if="!study.loading && !study.storageError" class="panel empty">{{ study.words.length ? 'Слів за цим запитом не знайдено.' : 'Словник порожній. Додайте слово або імпортуйте JSON.' }}</p>
  <WordEditor v-if="editor" :word="editor.word" :category="selected" :topic="selectedTopic" @close="editor = undefined" @saved="status = 'Слово збережено.'; error = ''" />
</template>
