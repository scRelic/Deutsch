<script setup lang="ts">
import { ArrowRight, CheckCircle2, Volume2 } from 'lucide-vue-next'
import { computed, ref, watch } from 'vue'
import { categories, germanLabel, levels, wordCount } from '../data'
import { finishSession, saveAnswer, startSession } from '../database'
import { answerCount, buildQueue, nextStep, ratings, reviewStatus, type Rating, type StudyFilters } from '../spacedRepetition'
import { useGermanSpeech } from '../speech'
import { useStudy } from '../stores'
import ProgressBar from '../components/ProgressBar.vue'
import WordDetails from '../components/WordDetails.vue'
import WordHeadword from '../components/WordHeadword.vue'
import { useLearningTime } from '../useLearningTime'

const study = useStudy()
const { speak, error: speechError, reset: resetSpeech } = useGermanSpeech()
const filters = ref<StudyFilters>({ level: '', category: '' })
const configuring = ref(false)
const busy = ref(false)
const error = ref('')
const revealedKey = ref('')
const session = computed(() => study.session)
const active = computed(() => Boolean(session.value?.pending.length))
const queue = computed(() => buildQueue(study.words, study.reviews, study.now, study.availableNew, filters.value))
const wordsById = computed(() => new Map(study.words.map((word) => [word.id, word])))
const pending = computed(() => (session.value?.pending ?? []).flatMap((id) => {
  const word = wordsById.value.get(id)
  return word ? [{ word, review: study.reviews.get(id) }] : []
}))
const eligible = computed(() => pending.value.filter(({ review }) => review?.lastAt != null || study.availableNew > 0))
const current = computed(() => eligible.value.find(({ review }) => !review || review.nextAt <= study.now))
useLearningTime(() => Boolean(current.value))
const nextAvailable = computed(() => eligible.value.reduce((earliest, { review }) => Math.min(earliest, review?.nextAt ?? Infinity), Infinity))
const attemptKey = computed(() => current.value && session.value ? `${session.value.token}:${session.value.revision}:${current.value.word.id}` : '')
const revealed = computed(() => Boolean(attemptKey.value && attemptKey.value === revealedKey.value))
const completed = computed(() => session.value?.answered.filter((id) => !session.value?.pending.includes(id)).length ?? 0)
const total = computed(() => completed.value + pending.value.length)
const dateFormat = new Intl.DateTimeFormat('uk', { dateStyle: 'medium', timeStyle: 'short' })
const waitingMinutes = computed(() => Math.max(1, Math.ceil((nextAvailable.value - study.now) / 60_000)))

watch(attemptKey, resetSpeech)
watch(session, (value) => {
  if (value?.pending.length) {
    configuring.value = false
    filters.value = { ...value.filters }
  }
}, { immediate: true })

async function perform(action: () => Promise<unknown>) {
  if (busy.value) return
  busy.value = true
  error.value = ''
  try {
    await action()
  } catch {
    error.value = 'Не вдалося зберегти зміни. Спробуйте ще раз.'
  } finally {
    busy.value = false
  }
}

function answer(rating: Rating) {
  if (!session.value || !current.value || !revealed.value) return
  const { token, revision } = session.value
  const { id } = current.value.word
  void perform(async () => {
    await saveAnswer(token, revision, id, rating)
    revealedKey.value = ''
  })
}

function finish() {
  const token = session.value?.token
  if (token) void perform(() => finishSession(token))
}
</script>

<template>
  <h1 class="page-title">Навчання</h1>
  <nav class="study-navigation" aria-label="Режим навчання">
    <RouterLink to="/study" class="pill selected" aria-current="page">Інтервальне повторення</RouterLink>
    <RouterLink to="/study/training" class="pill">Тренування</RouterLink>
  </nav>
  <p v-if="study.loading" class="panel empty" role="status">Завантаження…</p>
  <template v-else-if="!study.storageError">
    <p v-if="error" class="form-error notice" role="alert">{{ error }}</p>
    <section v-if="active" class="panel study-panel">
      <div class="flex items-center justify-between gap-3">
        <h2>Повторення слів</h2>
        <span class="muted">{{ completed }} / {{ total }}</span>
      </div>
      <ProgressBar v-if="total" :value="completed" :max="total" label="Прогрес сесії" />
      <template v-if="current">
        <div class="flashcard" aria-live="polite">
          <p class="muted">{{ current.word.level }} · {{ reviewStatus(current.review) }}</p>
          <strong><WordHeadword :word="current.word" /></strong>
          <p v-if="revealed">{{ current.word.ukrainian }}</p>
          <button class="icon-button" aria-label="Озвучити слово" @click="speak(germanLabel(current.word))"><Volume2 :size="19" /></button>
        </div>
        <p v-if="speechError" class="form-error" role="alert">{{ speechError }}</p>
        <button v-if="!revealed" class="button button-primary" @click="revealedKey = attemptKey">Показати переклад</button>
        <template v-else>
          <WordDetails :key="attemptKey" :word="current.word" expanded>
            <button v-if="current.word.example" class="button button-outline" @click="speak(current.word.example)"><Volume2 :size="17" /> Озвучити приклад</button>
          </WordDetails>
          <div class="rating-grid" aria-label="Оцінка відповіді">
            <button v-for="rating in ratings" :key="rating.id" class="button rating-button" :class="rating.id === 'good' ? 'button-primary' : 'button-outline'" :disabled="busy" @click="answer(rating.id)">
              {{ rating.label }}
              <span>{{ nextStep(current.review?.stage ?? -1, rating.id, study.now).label }}</span>
            </button>
          </div>
        </template>
      </template>
      <div v-else class="flashcard" role="status">
        <template v-if="Number.isFinite(nextAvailable)">
          <h3>Наступне повторення</h3>
          <p>{{ dateFormat.format(nextAvailable) }}</p>
          <p v-if="waitingMinutes <= 60">Через {{ waitingMinutes }} хв</p>
        </template>
        <h3 v-else>Денний ліміт нових слів вичерпано</h3>
      </div>
      <button class="button button-outline" :disabled="busy" @click="finish">Завершити сесію</button>
    </section>
    <section v-else-if="session && !configuring" class="panel study-panel">
      <div class="flashcard">
        <CheckCircle2 :size="32" />
        <h2>Підсумки сесії</h2>
        <p>Слів опрацьовано: {{ session.answered.length }} · Відповідей: {{ answerCount(session.counts) }}</p>
      </div>
      <dl class="study-metrics">
        <div v-for="rating in ratings" :key="rating.id"><dt>{{ rating.label }}</dt><dd>{{ session.counts[rating.id] }}</dd></div>
      </dl>
      <button class="button button-primary" @click="configuring = true">Нова сесія <ArrowRight :size="19" /></button>
    </section>
    <section v-else class="panel study-panel">
      <h2>Налаштування тренування</h2>
      <div class="form-grid">
        <label class="study-field">Рівень
          <select v-model="filters.level">
            <option value="">Усі рівні</option>
            <option v-for="level in levels" :key="level">{{ level }}</option>
          </select>
        </label>
        <label class="study-field">Частина мови
          <select v-model="filters.category">
            <option value="">Усі категорії</option>
            <option v-for="category in categories" :key="category.id" :value="category.id">{{ category.name }}</option>
          </select>
        </label>
      </div>
      <dl class="study-metrics">
        <div><dt>Прострочені</dt><dd>{{ wordCount(queue.overdue.length) }}</dd></div>
        <div><dt>На сьогодні</dt><dd>{{ wordCount(queue.dueToday.length) }}</dd></div>
        <div><dt>Нові</dt><dd>{{ wordCount(queue.fresh.length) }}</dd></div>
      </dl>
      <button class="button button-primary" :disabled="busy || !(queue.overdue.length + queue.dueToday.length + queue.fresh.length)" @click="perform(() => startSession(filters))">Почати сесію <ArrowRight :size="19" /></button>
      <p v-if="!study.words.length" class="muted">Додайте слова у <RouterLink class="underline" to="/dictionary">словник</RouterLink>, щоб почати навчання.</p>
      <p v-else-if="!(queue.overdue.length + queue.dueToday.length + queue.fresh.length)" class="muted">Зараз за цими фільтрами немає слів для тренування.</p>
    </section>
  </template>
</template>
