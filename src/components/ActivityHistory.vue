<script setup lang="ts">
import { ChevronLeft, ChevronRight } from 'lucide-vue-next'
import { computed, ref, watch } from 'vue'
import { dateForDay, emptyDay, wasActive } from '../analytics'
import { useAnalytics } from '../analyticsStore'

const analytics = useAnalytics()
const ranges = [7, 30, 90] as const
const range = ref<(typeof ranges)[number]>(7)
const metric = ref<'answers' | 'time'>('answers')
const monthOffset = ref(0)
const selectedDay = ref(analytics.today)
const fullDate = new Intl.DateTimeFormat('uk', { dateStyle: 'medium', timeZone: 'UTC' })
const shortDate = new Intl.DateTimeFormat('uk', { day: 'numeric', month: 'short', timeZone: 'UTC' })
const monthDate = new Intl.DateTimeFormat('uk', { month: 'long', year: 'numeric', timeZone: 'UTC' })
const minutes = new Intl.NumberFormat('uk', { maximumFractionDigits: 1 })
const weekdays = ['Пн', 'Вт', 'Ср', 'Чт', 'Пт', 'Сб', 'Нд']
const valueFor = (day: number) => analytics.summary.days.get(day) ?? emptyDay()
const selected = computed(() => valueFor(selectedDay.value))

const chart = computed(() => Array.from({ length: range.value }, (_, index) => {
  const day = analytics.today - range.value + 1 + index
  const value = valueFor(day)
  const amount = metric.value === 'time' ? value.milliseconds / 60_000 : value.reviews + value.training
  return { day, amount, formatted: minutes.format(amount) }
}))
const scale = computed(() => Math.max(1, ...chart.value.map(({ amount }) => amount)))
const month = computed(() => {
  const date = dateForDay(analytics.today)
  return new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth() + monthOffset.value, 1))
})
const calendar = computed(() => {
  const first = month.value
  const offset = (first.getUTCDay() + 6) % 7
  const count = new Date(Date.UTC(first.getUTCFullYear(), first.getUTCMonth() + 1, 0)).getUTCDate()
  const start = first.getTime() / 86_400_000
  return Array.from({ length: offset + count }, (_, position) => {
    const number = position - offset + 1
    const day = start + number - 1
    const value = valueFor(day)
    return { day, number, active: wasActive(value) }
  })
})

watch(() => analytics.today, (today, old) => {
  if (selectedDay.value === old && !monthOffset.value) selectedDay.value = today
})

function changeMonth(offset: number) {
  monthOffset.value += offset
  selectedDay.value = monthOffset.value ? month.value.getTime() / 86_400_000 : analytics.today
}
</script>

<template>
  <section class="panel daily-card" aria-labelledby="activity-title">
    <div class="section-header"><h2 id="activity-title">Активність</h2></div>
    <div class="flex flex-wrap gap-2" aria-label="Період активності">
      <button v-for="item in ranges" :key="item" type="button" class="pill" :class="{ selected: range === item }" :aria-pressed="range === item" @click="range = item">{{ item }} днів</button>
    </div>
    <label class="study-field activity-metric">Показник
      <select v-model="metric">
        <option value="answers">Відповіді</option>
        <option value="time">Активні хвилини</option>
      </select>
    </label>
    <p v-if="!chart.some(({ amount }) => amount > 0)" class="muted">Немає даних за вибраний період.</p>
    <template v-else>
      <div class="activity-chart" :style="{ gridTemplateColumns: `repeat(${range}, minmax(0, 1fr))` }" aria-hidden="true">
        <div v-for="row in chart" :key="row.day" class="activity-column" :title="`${fullDate.format(dateForDay(row.day))} · ${row.formatted}`">
          <span :style="{ height: `${100 * row.amount / scale}%` }"></span>
        </div>
      </div>
      <div class="flex justify-between muted"><span>{{ shortDate.format(dateForDay(chart[0].day)) }}</span><span>{{ shortDate.format(dateForDay(analytics.today)) }}</span></div>
      <details class="word-details">
        <summary>Значення за днями</summary>
        <dl class="stats-list">
          <div v-for="row in chart.filter(({ amount }) => amount > 0)" :key="row.day">
            <dt>{{ fullDate.format(dateForDay(row.day)) }}</dt><dd>{{ row.formatted }}</dd>
          </div>
        </dl>
      </details>
    </template>
  </section>

  <section class="panel daily-card" aria-labelledby="calendar-title">
    <div class="section-header"><h2 id="calendar-title">Календар активності</h2></div>
    <div class="calendar-controls">
      <button class="icon-button" aria-label="Попередній місяць" @click="changeMonth(-1)"><ChevronLeft :size="18" /></button>
      <strong>{{ monthDate.format(month) }}</strong>
      <button class="icon-button" aria-label="Наступний місяць" :disabled="monthOffset === 0" @click="changeMonth(1)"><ChevronRight :size="18" /></button>
    </div>
    <div class="activity-calendar">
      <span v-for="day in weekdays" :key="day" class="muted" aria-hidden="true">{{ day }}</span>
      <template v-for="cell in calendar" :key="cell.day">
        <span v-if="cell.number < 1" aria-hidden="true"></span>
        <button v-else type="button" class="calendar-day" :class="{ 'calendar-active': cell.active }" :aria-pressed="selectedDay === cell.day"
          :aria-label="`${fullDate.format(dateForDay(cell.day))}${cell.active ? ', було навчання' : ''}`"
          :disabled="cell.day > analytics.today" @click="selectedDay = cell.day">{{ cell.number }}</button>
      </template>
    </div>
    <p class="muted" aria-live="polite">{{ fullDate.format(dateForDay(selectedDay)) }} · {{ selected.reviews + selected.training }} відп. · {{ minutes.format(selected.milliseconds / 60_000) }} хв</p>
  </section>
</template>
