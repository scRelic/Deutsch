<script setup lang="ts">
import { Download } from 'lucide-vue-next'
import { computed, ref } from 'vue'
import { installPack } from '../database'
import { intervals } from '../spacedRepetition'
import { useStudy } from '../stores'
import { packAttribution, wordPacks } from '../wordPacks'
import type { PackLevel } from '../wordPackSchema'

const study = useStudy()
const installing = ref<PackLevel>()
const status = ref('')
const error = ref('')
const rows = computed(() => wordPacks.map(({ level, entries }) => {
  const words = study.words.filter((word) => word.level === level)
  return {
    level,
    available: entries.length,
    added: words.length,
    learned: words.filter(({ id }) => study.reviews.get(id)?.stage === intervals.length - 1).length,
  }
}))

async function install(level: PackLevel) {
  if (installing.value) return
  installing.value = level
  status.value = ''
  error.value = ''
  try {
    const { added, skipped } = await installPack(level)
    status.value = `${level}. Додано ${added}, уже у словнику ${skipped}.`
  } catch {
    error.value = `Не вдалося встановити набір ${level}.`
  } finally {
    installing.value = undefined
  }
}
</script>

<template>
  <section class="panel study-panel settings-study" aria-labelledby="word-packs-title">
    <h2 id="word-packs-title">Словникові набори</h2>
    <p class="muted">Початкові добірки за рівнями. «У словнику» та «Вивчено» враховують також власні записи.</p>
    <div v-for="row in rows" :key="row.level" class="pack-row">
      <div class="flex items-center justify-between gap-2">
        <h3>{{ row.level }}</h3>
        <button class="button button-outline" :disabled="!!installing || study.loading || study.storageError" @click="install(row.level)">
          <Download :size="17" /> {{ installing === row.level ? 'Встановлення…' : `Встановити ${row.level}` }}
        </button>
      </div>
      <dl class="study-metrics pack-metrics">
        <div><dt>У наборі</dt><dd>{{ row.available }}</dd></div>
        <div><dt>У словнику</dt><dd>{{ row.added }}</dd></div>
        <div><dt>Вивчено</dt><dd>{{ row.learned }}</dd></div>
      </dl>
    </div>
    <p v-if="status" role="status" class="muted">{{ status }}</p>
    <p v-if="error" role="alert" class="form-error">{{ error }}</p>
    <p class="muted">Граматичні джерела: <a class="underline" :href="packAttribution.url">{{ packAttribution.title }}</a> · <a class="underline" :href="packAttribution.licenseUrl">{{ packAttribution.license }}</a>. Приклади та переклади підготовлено для Deutsch.</p>
  </section>
</template>
