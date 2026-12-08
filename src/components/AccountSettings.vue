<script setup lang="ts">
import { LogOut, UserRound } from 'lucide-vue-next'
import { useAuth } from '../authStore'

const auth = useAuth()
</script>

<template>
  <section class="panel study-panel account-panel" aria-labelledby="account-title">
    <div class="flex items-center gap-3">
      <span class="tile-icon" data-color="lime" aria-hidden="true"><UserRound :size="21" /></span>
      <div class="min-w-0">
        <h2 id="account-title">{{ auth.user ? auth.user.name : auth.offlineAccount ? 'Локальний доступ до облікового запису' : 'Гостьовий режим' }}</h2>
        <p v-if="auth.user" class="muted">{{ auth.user.email }}</p>
        <p v-else class="muted">{{ auth.offlineAccount ? 'Слова й прогрес доступні на цьому пристрої.' : 'Слова й прогрес гостя зберігаються на цьому пристрої.' }}</p>
      </div>
    </div>
    <p v-if="auth.user" class="muted">Слова й прогрес цього облікового запису зберігаються окремо на цьому пристрої.</p>
    <p v-if="auth.error" class="form-error" role="alert">{{ auth.error }}</p>
    <p v-else-if="!auth.online" class="muted" role="status">Немає з’єднання з інтернетом.</p>
    <p v-else-if="auth.sessionWarning" class="muted" role="status">{{ auth.sessionWarning }}</p>
    <button v-if="auth.user" class="button button-outline" :disabled="auth.busy || !auth.online" :aria-busy="auth.busy" @click="auth.signOut()">
      <LogOut :size="19" /> {{ auth.busy ? 'Зачекайте…' : 'Вийти з облікового запису' }}
    </button>
    <div v-else class="flex flex-wrap gap-2">
      <RouterLink class="button button-primary" to="/login" @click="auth.error = ''">Увійти</RouterLink>
      <RouterLink class="button button-outline" to="/register" @click="auth.error = ''">Зареєструватися</RouterLink>
      <button v-if="auth.sessionWarning && auth.online" class="button button-outline" @click="auth.retrySession()">Перевірити сеанс</button>
      <button v-if="auth.offlineAccount" class="button button-outline" @click="auth.continueAsGuest()">Продовжити як гість</button>
    </div>
  </section>
</template>
