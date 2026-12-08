<script setup lang="ts">
import { ArrowRight, Flame, Trophy } from 'lucide-vue-next'
import { computed } from 'vue'
import { dateForDay } from '../analytics'
import { useAnalytics } from '../analyticsStore'
import { categories, germanLabel, levels, topics, type Word } from '../data'
import { intervals } from '../spacedRepetition'
import { useStudy } from '../stores'
import { trainingModes } from '../training'
import { wordTopic } from '../wordPacks'
import ActivityHistory from '../components/ActivityHistory.vue'
import DailyGoals from '../components/DailyGoals.vue'
import ProgressBar from '../components/ProgressBar.vue'

const study = useStudy()
const analytics = useAnalytics()
const learned = (word: Word) => study.reviews.get(word.id)?.stage === intervals.length - 1
const shortDate = new Intl.DateTimeFormat('uk', { weekday: 'short', day: 'numeric', month: 'short', timeZone: 'UTC' })
const modeLabel = (id: string) => trainingModes.find((mode) => mode.id === id)?.label
const wordMilestones = [10, 50, 100, 500, 1000]
const streakMilestones = [7, 30, 100]

function breakdown<T extends string>(
  entries: readonly { id: T; name: string }[], select: (word: Word) => T,
) {
  const counts = new Map<T, { total: number; learned: number }>()
  for (const word of study.words) {
    const id = select(word)
    const count = counts.get(id) ?? { total: 0, learned: 0 }
    count.total++
    if (learned(word)) count.learned++
    counts.set(id, count)
  }
  return entries.flatMap(({ id, name }) => {
    const count = counts.get(id)
    return count ? [{ name, ...count }] : []
  })
}

const groups = computed(() => [
  { title: 'За рівнем', rows: breakdown(levels.map((id) => ({ id, name: id })), (word) => word.level) },
  { title: 'За темою', rows: breakdown([...topics, { id: '', name: 'Без теми' }], (word) => wordTopic(word) ?? '') },
  { title: 'За частиною мови', rows: breakdown(categories, (word) => word.category) },
])
const accuracy = computed(() => trainingModes.flatMap(({ id, label }) => {
  const score = analytics.summary.accuracy.get(id)
  return score?.total ? [{ label, ...score, percent: Math.round(score.correct / score.total * 100) }] : []
}))
const hardWords = computed(() => analytics.summary.hardest.slice(0, 8))
const mistakes = computed(() => analytics.summary.errors.slice(0, 6))
function practice(ids: Iterable<number>) {
  const selected = new Set(ids)
  return { path: '/study/training', query: { focus: study.words.flatMap(({ id, syncId }) => selected.has(id) && syncId ? [syncId] : []) } }
}
</script>

<template>
  <h1 class="page-title">Статистика</h1>
  <p v-if="analytics.storageError || study.storageError" class="notice form-error" role="alert">Не вдалося завантажити всі локальні дані.</p>
  <div class="stats-grid">
    <section class="panel daily-card">
      <span class="tile-icon" data-color="peach"><Flame :size="22" /></span>
      <h2>Поточна серія</h2>
      <p class="score"><strong>{{ analytics.summary.streak.current }}</strong> дн.</p>
    </section>
    <section class="panel daily-card">
      <span class="tile-icon" data-color="lime"><Trophy :size="22" /></span>
      <h2>Найдовша серія</h2>
      <p class="score"><strong>{{ analytics.summary.streak.best }}</strong> дн.</p>
    </section>
  </div>

  <section class="panel daily-card">
    <div class="section-header"><h2>Щоденні цілі</h2><RouterLink class="text-link" to="/settings" aria-label="Змінити цілі"><ArrowRight :size="19" /></RouterLink></div>
    <DailyGoals />
  </section>
  <ActivityHistory />

  <section class="panel daily-card">
    <div class="section-header"><h2>Прогноз повторень · 7 днів</h2></div>
    <p class="muted">Сьогодні враховано також прострочені слова.</p>
    <dl class="stats-list">
      <div v-for="(count, index) in analytics.forecast" :key="index">
        <dt>{{ shortDate.format(dateForDay(analytics.today + index)) }}</dt><dd>{{ count }}</dd>
      </div>
    </dl>
  </section>

  <section class="panel daily-card">
    <div class="section-header"><h2>Словниковий запас</h2><p class="score"><strong>{{ study.learnedCount }}</strong> / {{ study.words.length }}</p></div>
    <p class="muted">Вивчені слова із загальної кількості.</p>
    <ProgressBar v-if="study.words.length" :value="study.learnedCount" :max="study.words.length" label="Вивчені слова" />
    <p v-else class="muted">У словнику ще немає слів.</p>
    <div v-if="study.words.length" class="stats-grid">
      <details v-for="group in groups" :key="group.title" class="word-details">
        <summary>{{ group.title }}</summary>
        <dl class="stats-list">
          <div v-for="row in group.rows" :key="row.name"><dt>{{ row.name }}</dt><dd>{{ row.learned }} / {{ row.total }}</dd></div>
        </dl>
      </details>
    </div>
  </section>

  <section class="panel daily-card">
    <div class="section-header"><h2>Точність тренувань</h2></div>
    <dl v-if="accuracy.length" class="stats-list">
      <div v-for="row in accuracy" :key="row.label"><dt>{{ row.label }}</dt><dd>{{ row.percent }}% · {{ row.correct }} / {{ row.total }}</dd></div>
    </dl>
    <p v-else class="muted">Ще немає відповідей у тренуваннях.</p>
  </section>

  <section class="panel daily-card">
    <div class="section-header">
      <h2>Складні слова</h2>
      <RouterLink v-if="hardWords.length" class="text-link" :to="practice(hardWords.map(({ word }) => word.id))" aria-label="Тренувати складні слова"><ArrowRight :size="19" /></RouterLink>
    </div>
    <ul v-if="hardWords.length" class="training-mistakes">
      <li v-for="item in hardWords" :key="item.word.id" class="stats-mistake"><RouterLink :to="practice([item.word.id])" class="underline" lang="de">{{ germanLabel(item.word) }}</RouterLink><span class="muted">Помилки · {{ item.reviewErrors + item.trainingErrors }}</span></li>
    </ul>
    <p v-else class="muted">Складні слова з’являться після перших помилок.</p>
  </section>

  <section class="panel daily-card">
    <div class="section-header"><h2>Часті помилки</h2></div>
    <ul v-if="mistakes.length" class="training-mistakes">
      <li v-for="(item, index) in mistakes" :key="index" class="stats-mistake">
        <div>
          <p><del>{{ item.answer }}</del> → <strong>{{ item.expected }}</strong></p>
          <p class="muted">{{ modeLabel(item.exercise) }} · {{ item.count }}</p>
        </div>
        <RouterLink v-if="item.wordIds.size" class="text-link" :to="practice(item.wordIds)" aria-label="Тренувати це слово"><ArrowRight :size="18" /></RouterLink>
      </li>
    </ul>
    <p v-else class="muted">Помилок у тренуваннях ще немає.</p>
  </section>

  <section class="panel daily-card">
    <div class="section-header"><h2>Досягнення</h2></div>
    <p class="muted">Вивчено хоча б раз · {{ analytics.summary.learned }} слів</p>
    <ul class="milestones">
      <li v-for="goal in wordMilestones" :key="goal" :class="{ achieved: analytics.summary.learned >= goal }">
        <Trophy v-if="analytics.summary.learned >= goal" :size="16" />{{ goal }} слів<span class="sr-only"> · {{ analytics.summary.learned >= goal ? 'досягнуто' : 'ще не досягнуто' }}</span>
      </li>
    </ul>
    <p class="muted">Дні навчання поспіль</p>
    <ul class="milestones">
      <li v-for="goal in streakMilestones" :key="goal" :class="{ achieved: analytics.summary.streak.best >= goal }">
        <Flame v-if="analytics.summary.streak.best >= goal" :size="16" />{{ goal }} днів<span class="sr-only"> · {{ analytics.summary.streak.best >= goal ? 'досягнуто' : 'ще не досягнуто' }}</span>
      </li>
    </ul>
  </section>
</template>
