<script setup lang="ts">
import { BookOpen, ChartNoAxesColumn, GraduationCap, House, Settings } from 'lucide-vue-next'
import { usePreferences, useStudy } from './stores'
import { useAuth } from './authStore'
import { localDatabase } from './database'
import { useSync } from './syncStore'

const auth = useAuth()
const sync = useSync()
usePreferences()
const study = useStudy()
const tabs = [
  { path: '/', label: 'Головна', icon: House },
  { path: '/dictionary', label: 'Словник', icon: BookOpen },
  { path: '/study', label: 'Навчання', icon: GraduationCap },
  { path: '/statistics', label: 'Статистика', icon: ChartNoAxesColumn },
]
</script>

<template>
  <header class="app-header">
    <div class="shell flex items-center justify-between">
      <RouterLink to="/" class="brand">
        <span class="brand-icon" aria-hidden="true">D<span>.</span></span>
        <span>Deutsch<span class="brand-dot">.</span></span>
      </RouterLink>
      <RouterLink class="icon-button" to="/settings" aria-label="Налаштування">
        <Settings :size="21" />
      </RouterLink>
    </div>
  </header>
  <main class="shell page">
    <div v-if="auth.checking" class="panel study-panel">
      <p role="status">Перевіряємо сеанс…</p>
      <button class="button button-outline" @click="auth.continueAsGuest()">Продовжити як гість</button>
    </div>
    <template v-else>
      <p v-if="study.storageError" class="notice" role="status">Локальне сховище недоступне. Прогрес цієї сесії може не зберегтися.</p>
      <aside v-if="auth.user && sync.offerImport" class="panel study-panel account-panel" aria-label="Гостьові дані">
        <h2>Перенести гостьовий прогрес?</h2>
        <p class="muted">Слова, повторення та історія тренувань гостя будуть додані до цього облікового запису. Дані гостя залишаться на пристрої.</p>
        <p v-if="sync.importError" class="form-error" role="alert">{{ sync.importError }}</p>
        <div class="flex flex-wrap gap-2">
          <button class="button button-primary" :disabled="sync.importBusy" @click="sync.chooseImport(true)">Перенести</button>
          <button class="button button-outline" :disabled="sync.importBusy" @click="sync.chooseImport(false)">Пропустити</button>
        </div>
      </aside>
      <RouterView v-slot="{ Component, route }">
        <component :is="Component" :key="`${localDatabase.name}:${route.path}`" />
      </RouterView>
    </template>
  </main>
  <nav class="bottom-nav" aria-label="Головна навігація">
    <div class="shell nav-inner">
      <RouterLink v-for="tab in tabs" :key="tab.path" :to="tab.path" class="nav-link" :class="{ 'nav-section-active': tab.path === '/study' && $route.path === '/study/training' }">
        <span class="nav-icon"><component :is="tab.icon" :size="21" /></span>
        {{ tab.label }}
      </RouterLink>
    </div>
  </nav>
</template>
