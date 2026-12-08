<script setup lang="ts">
import { liveQuery } from 'dexie'
import { ArrowRight, Volume2 } from 'lucide-vue-next'
import { computed, onBeforeUnmount, ref, watch } from 'vue'
import { useRoute } from 'vue-router'
import { categories, levels, wordCount } from '../data'
import { getDatabase } from '../database'
import { supportsGermanSpeech, useGermanSpeech } from '../speech'
import { trainingModes, trainingStats, type TrainingResult, type TrainingSession, type TrainingSettings } from '../training'
import { advanceTraining, beginTraining, retryTraining, submitTrainingAnswer } from '../trainingStorage'
import ProgressBar from '../components/ProgressBar.vue'
import TrainingFeedback from '../components/TrainingFeedback.vue'
import TrainingSummary from '../components/TrainingSummary.vue'
import { useStudy } from '../stores'
import { useLearningTime } from '../useLearningTime'

const sizes = [10, 20, 30] as const
const letters = ['ä', 'ö', 'ü', 'ß']
const canListen = supportsGermanSpeech()
const { speak, error: speechError, reset: resetSpeech } = useGermanSpeech()
const route = useRoute()
const study = useStudy()
const target = computed(() => {
  const raw = route.query.focus
  const keys = new Set((Array.isArray(raw) ? raw : [raw]).filter((id): id is string => typeof id === 'string'))
  if (!keys.size) return undefined
  return new Set(study.words.flatMap(({ id, syncId }) => syncId && keys.has(syncId) ? [id] : []))
})
const settings = ref<TrainingSettings>({ mode: 'de-ua', size: 10, level: '', category: '', source: 'all' })
const session = ref<TrainingSession>()
const history = ref<TrainingResult[]>([])
const selectedResult = ref<string>()
const configuring = ref(false)
const loading = ref(true)
const busy = ref(false)
const error = ref('')
const storageError = ref(false)
const answerText = ref('')
const input = ref<HTMLInputElement>()
const active = computed(() => session.value && session.value.finishedAt === undefined ? session.value : undefined)
const question = computed(() => active.value?.questions[active.value.index])
const answer = computed(() => active.value?.answers[active.value.index])
useLearningTime(() => Boolean(question.value && !selectedResult.value))
const result = computed(() => history.value.find(({ token }) => token === (selectedResult.value ?? session.value?.token)))
const dateFormat = new Intl.DateTimeFormat('uk', { dateStyle: 'medium', timeStyle: 'short' })
const modeLabel = (id: string) => trainingModes.find((mode) => mode.id === id)?.label

const db = getDatabase()
const subscription = liveQuery(() => db.transaction('r', db.trainingSessions, db.trainingHistory, async () => ({
  session: await db.trainingSessions.get('active'),
  history: await db.trainingHistory.orderBy('finishedAt').reverse().toArray(),
}))).subscribe({
  next(snapshot) {
    const firstLoad = loading.value
    if (snapshot.session && snapshot.session.token !== session.value?.token) {
      settings.value = { ...snapshot.session.settings }
      if (snapshot.session.finishedAt === undefined) configuring.value = false
    }
    session.value = snapshot.session
    history.value = snapshot.history
    loading.value = false
    if (firstLoad && target.value && (!snapshot.session || snapshot.session.finishedAt !== undefined)) {
      settings.value = { mode: 'mixed', size: 10, level: '', category: '', source: 'all' }
      configuring.value = true
    }
  },
  error() {
    storageError.value = true
    loading.value = false
  },
})
onBeforeUnmount(() => subscription.unsubscribe())

watch(() => active.value ? `${active.value.token}:${active.value.index}` : '', () => {
  answerText.value = ''
  resetSpeech()
})

async function perform(action: () => Promise<unknown>) {
  if (busy.value) return
  busy.value = true
  error.value = ''
  try {
    await action()
  } catch {
    error.value = 'Не вдалося зберегти тренування. Спробуйте ще раз.'
  } finally {
    busy.value = false
  }
}

function start() {
  void perform(async () => {
    if (await beginTraining(settings.value, canListen, target.value)) {
      selectedResult.value = undefined
      configuring.value = false
    } else {
      error.value = 'За цими налаштуваннями бракує слів або однозначних варіантів. Змініть фільтри чи режим.'
    }
  })
}

function submit(value: string | null) {
  if (!active.value || answer.value) return
  const { token, index } = active.value
  void perform(() => submitTrainingAnswer(token, index, value))
}

function advance() {
  if (!active.value || !answer.value) return
  const { token, index } = active.value
  void perform(() => advanceTraining(token, index))
}

function retry(token: string) {
  void perform(async () => {
    await retryTraining(token)
    selectedResult.value = undefined
    configuring.value = false
  })
}

function insertLetter(letter: string) {
  const field = input.value
  if (!field) return
  const start = field.selectionStart ?? field.value.length
  const end = field.selectionEnd ?? start
  field.focus()
  field.setRangeText(letter, start, end, 'end')
  answerText.value = field.value
}
</script>

<template>
  <h1 class="page-title">Тренування</h1>
  <nav class="study-navigation" aria-label="Режим навчання">
    <RouterLink to="/study" class="pill">Інтервальне повторення</RouterLink>
    <RouterLink to="/study/training" class="pill selected" aria-current="page">Тренування</RouterLink>
  </nav>
  <p v-if="loading" class="panel empty" role="status">Завантаження…</p>
  <p v-else-if="storageError" class="panel empty" role="alert">Сховище тренувань недоступне.</p>
  <template v-else>
    <p v-if="error" class="form-error notice" role="alert">{{ error }}</p>
    <section v-if="active && question && !selectedResult" class="panel study-panel">
      <div class="flex items-center justify-between gap-3">
        <h2>{{ modeLabel(question.exercise) }}</h2>
        <span class="muted">{{ active.index + 1 }} / {{ active.questions.length }}</span>
      </div>
      <ProgressBar :value="active.answers.length" :max="active.questions.length" label="Прогрес тренування" />
      <p v-if="active.questions.length < active.settings.size && active.index === 0" class="muted" role="status">У цій сесії {{ wordCount(active.questions.length) }}.</p>
      <div class="flashcard training-card">
        <template v-if="question.exercise === 'listening'">
          <h3>Прослухайте й запишіть почуте</h3>
          <button v-if="canListen && question.audio" class="button button-outline" @click="speak(question.audio)"><Volume2 :size="19" /> Прослухати</button>
        </template>
        <template v-else>
          <p v-if="question.exercise === 'grammar'">{{ question.explanation }}</p>
          <p v-else-if="question.exercise === 'articles'">Виберіть артикль</p>
          <p v-else-if="question.exercise === 'writing'">Запишіть німецькою</p>
          <p v-else>Виберіть переклад</p>
          <strong :lang="question.language">{{ question.prompt }}</strong>
          <p v-if="question.exercise === 'grammar' || question.exercise === 'articles'" class="muted">{{ question.translation }}</p>
        </template>
      </div>
      <p v-if="question.exercise === 'listening' && !canListen" class="form-error" role="status">Цей браузер не підтримує озвучування. Пропустіть завдання.</p>
      <p v-if="speechError" class="form-error" role="alert">{{ speechError }}</p>
      <template v-if="!answer">
        <div v-if="question.options" class="training-options" :class="{ 'article-options': question.exercise === 'articles' }">
          <button v-for="option in question.options" :key="option" class="button button-outline" :disabled="busy" :lang="question.exercise === 'de-ua' ? 'uk' : 'de'" @click="submit(option)">{{ option }}</button>
        </div>
        <form v-else-if="question.exercise !== 'listening' || canListen" class="training-answer" @submit.prevent="submit(answerText)">
          <label class="study-field">Ваша відповідь
            <input ref="input" v-model="answerText" lang="de" autocomplete="off" autocapitalize="off" :spellcheck="false" maxlength="300" required />
          </label>
          <div class="symbol-keys" aria-label="Німецькі символи">
            <button v-for="letter in letters" :key="letter" type="button" class="button button-outline" lang="de" @pointerdown.prevent @click="insertLetter(letter)">{{ letter }}</button>
          </div>
          <button class="button button-primary" :disabled="busy || !answerText.trim()">Перевірити</button>
        </form>
        <button v-if="question.exercise === 'listening'" class="button button-outline" :disabled="busy" @click="submit(null)">Пропустити аудіозавдання</button>
      </template>
      <template v-else>
        <TrainingFeedback :question="question" :answer="answer" />
        <button class="button button-primary" :disabled="busy" @click="advance">
          {{ active.index + 1 === active.questions.length ? 'Підсумки' : 'Далі' }} <ArrowRight :size="19" />
        </button>
      </template>
    </section>
    <section v-else-if="result && !configuring" class="panel study-panel">
      <TrainingSummary :result="result" />
      <button v-if="!active && trainingStats(result.answers).errors" class="button button-primary" :disabled="busy" @click="retry(result.token)">Повторити помилки</button>
      <button v-if="active" class="button button-primary" @click="selectedResult = undefined">Продовжити тренування</button>
      <button v-else class="button button-outline" @click="configuring = true; selectedResult = undefined">Нове тренування</button>
    </section>
    <form v-else class="panel study-panel" @submit.prevent="start">
      <h2>Налаштування сесії</h2>
      <p v-if="target" class="muted">Добірка зі статистики · {{ wordCount(target.size) }}.</p>
      <label class="study-field">Режим
        <select v-model="settings.mode">
          <option v-for="mode in trainingModes" :key="mode.id" :value="mode.id" :disabled="mode.id === 'listening' && !canListen">{{ mode.label }}</option>
        </select>
      </label>
      <p v-if="!canListen" class="muted">Аудіювання недоступне в цьому браузері. Змішаний режим використовує інші вправи.</p>
      <div class="form-grid">
        <label class="study-field">Кількість слів
          <select v-model="settings.size"><option v-for="size in sizes" :key="size" :value="size">{{ size }}</option></select>
        </label>
        <label class="study-field">Джерело
          <select v-model="settings.source"><option value="all">Усі слова</option><option value="due">Слова на повторення</option></select>
        </label>
        <label class="study-field">Рівень
          <select v-model="settings.level"><option value="">Усі рівні</option><option v-for="level in levels" :key="level">{{ level }}</option></select>
        </label>
        <label class="study-field">Категорія
          <select v-model="settings.category"><option value="">Усі категорії</option><option v-for="category in categories" :key="category.id" :value="category.id">{{ category.name }}</option></select>
        </label>
      </div>
      <button class="button button-primary" :disabled="busy || (target && (study.loading || !target.size)) || (settings.mode === 'listening' && !canListen)">Почати тренування <ArrowRight :size="19" /></button>
    </form>
    <section v-if="history.length" class="panel study-panel training-history">
      <h2>Історія тренувань</h2>
      <ul>
        <li v-for="entry in history" :key="entry.token">
          <button class="training-history-row" @click="selectedResult = entry.token; configuring = false">
            <span>{{ modeLabel(entry.settings.mode) }} <time class="muted block" :datetime="new Date(entry.finishedAt).toISOString()">{{ dateFormat.format(entry.finishedAt) }}</time></span>
            <span>{{ trainingStats(entry.answers).accuracy ?? '—' }}<span v-if="trainingStats(entry.answers).accuracy !== null">%</span></span>
          </button>
        </li>
      </ul>
    </section>
  </template>
</template>
