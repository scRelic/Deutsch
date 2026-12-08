<script setup lang="ts">
import { RefreshCw } from 'lucide-vue-next'
import { useAuth } from '../authStore'
import { useSync } from '../syncStore'

const auth = useAuth()
const sync = useSync()
const date = new Intl.DateTimeFormat('uk', { dateStyle: 'medium', timeStyle: 'short' })
</script>

<template>
  <section v-if="auth.user || auth.offlineAccount" class="panel study-panel settings-study" aria-labelledby="sync-title">
    <h2 id="sync-title">Синхронізація</h2>
    <p class="muted" role="status">
      <template v-if="!auth.user">Зміни збережено на пристрої. Синхронізація відновиться після підтвердження сеансу.</template>
      <template v-else-if="sync.status === 'offline'">Офлайн. Зміни очікують на синхронізацію.</template>
      <template v-else-if="sync.status === 'retry'">Не вдалося синхронізувати. Повторимо автоматично.</template>
      <template v-else-if="sync.status === 'syncing'">Синхронізуємо…</template>
      <template v-else>Змін в очікуванні: {{ sync.pending }}.</template>
    </p>
    <p v-if="sync.lastSuccess" class="muted">Останній успішний обмін: <time :datetime="new Date(sync.lastSuccess).toISOString()">{{ date.format(sync.lastSuccess) }}</time></p>
    <button class="button button-outline" :disabled="!auth.user || !auth.online || sync.status === 'syncing'" @click="sync.synchronize(true)"><RefreshCw :size="18" /> Синхронізувати зараз</button>
    <div v-if="sync.conflicts" class="account-panel">
      <p class="muted">Конфліктів: {{ sync.conflicts }}. Збережено версію сервера. Локальні варіанти можна завантажити.</p>
      <button class="button button-outline" @click="sync.downloadConflicts()">Завантажити конфлікти</button>
    </div>
  </section>
</template>
