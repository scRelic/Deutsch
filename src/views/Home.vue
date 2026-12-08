<script setup lang="ts">
import { ArrowDownRight, ArrowRight, BookOpen, ChevronRight, Target } from 'lucide-vue-next'
import { categories, wordCount } from '../data'
import { useStudy } from '../stores'
import WordList from '../components/WordList.vue'
import DailyGoals from '../components/DailyGoals.vue'
import { useAnalytics } from '../analyticsStore'

const study = useStudy()
const analytics = useAnalytics()
</script>

<template>
  <section class="hero">
    <div class="hero-art" aria-hidden="true">
      <div class="art-orbit"></div>
      <div class="art-card art-back"></div>
      <div class="art-card art-front" lang="de">Aa<span>.</span></div>
      <span class="art-star">✦</span>
      <span class="art-star art-star-small">✧</span>
    </div>
    <div class="hero-copy">
      <p class="hero-kicker"><span class="flag" aria-hidden="true"></span> НІМЕЦЬКА ЩОДНЯ</p>
      <h1 lang="de">Hallo!</h1>
      <p class="hero-description">Маленький крок до вільної німецької.</p>
      <RouterLink to="/study" class="button button-lime">{{ study.session?.pending.length ? 'Продовжити повторення' : 'Почати повторення' }} <ArrowRight :size="19" /></RouterLink>
    </div>
  </section>

  <section class="panel daily-card" aria-labelledby="daily-title">
    <div class="flex items-center gap-3">
      <span class="tile-icon" data-color="lime"><Target :size="22" /></span>
      <div class="flex-1">
        <h2 id="daily-title">Щоденні цілі</h2>
        <p class="muted">Поточна серія · {{ analytics.summary.streak.current }} дн.</p>
      </div>
      <RouterLink class="text-link" to="/statistics" aria-label="Відкрити статистику"><ChevronRight :size="19" /></RouterLink>
    </div>
    <DailyGoals />
    <dl class="study-metrics home-metrics">
      <div><dt>Прострочені</dt><dd>{{ study.queue.overdue.length }}</dd></div>
      <div><dt>Готові сьогодні</dt><dd>{{ study.queue.dueToday.length }}</dd></div>
      <div><dt>Відповідей сьогодні</dt><dd>{{ study.todayCount }}</dd></div>
      <div><dt>Вивчені</dt><dd>{{ study.learnedCount }}</dd></div>
    </dl>
  </section>

  <div class="home-grid">
    <section aria-labelledby="categories-title">
      <div class="section-header"><h2 id="categories-title">Категорії</h2><ArrowDownRight :size="19" class="muted" aria-hidden="true" /></div>
      <div class="category-grid">
        <RouterLink v-for="category in categories" :key="category.id" :to="{ path: '/dictionary', query: { category: category.id } }" class="panel category">
          <div class="flex items-start justify-between gap-2">
            <span class="tile-icon" :data-color="category.color"><component :is="category.icon" :size="21" /></span>
            <ChevronRight class="muted category-arrow" :size="17" />
          </div>
          <h3>{{ category.name }}</h3>
          <p class="muted">{{ wordCount(study.words.filter((word) => word.category === category.id).length) }}</p>
        </RouterLink>
      </div>
    </section>
    <section aria-labelledby="words-title">
      <div class="section-header">
        <h2 id="words-title">Слова на сьогодні</h2>
        <RouterLink class="text-link" to="/dictionary" aria-label="Відкрити словник"><BookOpen :size="19" /></RouterLink>
      </div>
      <WordList v-if="study.dailyWords.length" :words="study.dailyWords.slice(0, 5)" />
      <p v-else-if="!study.loading" class="panel empty">{{ study.words.length ? 'Зараз немає слів для повторення.' : 'Додайте слова у словник, щоб почати повторення.' }}</p>
    </section>
  </div>
</template>
