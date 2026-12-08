<script setup lang="ts">
import { LogIn, UserPlus } from 'lucide-vue-next'
import { computed, ref, watch } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { useAuth } from '../authStore'

const auth = useAuth()
const route = useRoute()
const router = useRouter()
const registration = computed(() => route.name === 'register')
const name = ref('')
const email = ref('')
const password = ref('')
watch(() => auth.user, (user) => {
  if (user) void router.replace('/settings')
}, { immediate: true })

async function submit() {
  const success = registration.value
    ? await auth.signUp(name.value.trim(), email.value.trim(), password.value)
    : await auth.signIn(email.value.trim(), password.value)
  if (success) password.value = ''
}

function guest() {
  auth.continueAsGuest()
  void router.replace('/')
}
</script>

<template>
  <h1 class="page-title">{{ registration ? 'Реєстрація' : 'Вхід' }}</h1>
  <form class="panel study-panel account-panel" @submit.prevent="submit">
    <label v-if="registration" class="study-field">Ім’я
      <input v-model="name" name="name" autocomplete="name" required maxlength="100" />
    </label>
    <label class="study-field">Електронна пошта
      <input v-model="email" name="email" type="email" autocomplete="email" autocapitalize="off" required maxlength="254" />
    </label>
    <label class="study-field">Пароль
      <input v-model="password" name="password" type="password" :autocomplete="registration ? 'new-password' : 'current-password'" :minlength="registration ? 12 : undefined" maxlength="128" required :aria-describedby="registration ? 'password-rule' : undefined" />
    </label>
    <p v-if="registration" id="password-rule" class="muted">Щонайменше 12 символів.</p>
    <p v-if="auth.error" class="form-error" role="alert">{{ auth.error }}</p>
    <p v-else-if="!auth.online" class="muted" role="status">Немає з’єднання з інтернетом. Гостьовий режим доступний офлайн.</p>
    <button class="button button-primary" :disabled="auth.busy || !auth.online" :aria-busy="auth.busy">
      <component :is="registration ? UserPlus : LogIn" :size="19" />
      {{ auth.busy ? 'Зачекайте…' : registration ? 'Зареєструватися' : 'Увійти' }}
    </button>
    <RouterLink class="button button-outline" :to="registration ? '/login' : '/register'" @click="auth.error = ''">
      {{ registration ? 'Уже є обліковий запис? Увійти' : 'Створити обліковий запис' }}
    </RouterLink>
    <button type="button" class="button account-guest" :disabled="auth.busy" @click="guest">Продовжити як гість</button>
  </form>
</template>
