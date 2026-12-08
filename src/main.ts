import { createApp } from 'vue'
import { createPinia } from 'pinia'
import { createRouter, createWebHistory } from 'vue-router'
import App from './App.vue'
import Home from './views/Home.vue'
import Dictionary from './views/Dictionary.vue'
import Study from './views/Study.vue'
import Training from './views/Training.vue'
import Statistics from './views/Statistics.vue'
import Settings from './views/Settings.vue'
import AccountAccess from './views/AccountAccess.vue'
import './style.css'

const router = createRouter({
  history: createWebHistory(),
  scrollBehavior: (_to, _from, saved) => saved ?? { top: 0 },
  routes: [
    { path: '/', component: Home },
    { path: '/dictionary', component: Dictionary },
    { path: '/study', component: Study },
    { path: '/study/training', component: Training },
    { path: '/statistics', component: Statistics },
    { path: '/settings', component: Settings },
    { path: '/login', name: 'login', component: AccountAccess },
    { path: '/register', name: 'register', component: AccountAccess },
    { path: '/:pathMatch(.*)*', redirect: '/' },
  ],
})

createApp(App).use(createPinia()).use(router).mount('#app')
