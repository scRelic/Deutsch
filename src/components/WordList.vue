<script setup lang="ts">
import { Check, Languages } from 'lucide-vue-next'
import { categories, type Word } from '../data'
import { useStudy } from '../stores'
import WordHeadword from './WordHeadword.vue'
import { reviewStatus } from '../spacedRepetition'

defineProps<{ words: Word[] }>()
const study = useStudy()
const groups = Object.fromEntries(categories.map((category) => [category.id, category]))
</script>

<template>
  <ul class="panel word-list">
    <li v-for="word in words" :key="word.id" class="word-item">
      <div class="word-row">
        <span class="tile-icon" :data-color="groups[word.category].color"><Languages :size="19" /></span>
        <div class="min-w-0 flex-1">
          <strong><WordHeadword :word="word" /></strong>
          <span class="muted block">{{ word.ukrainian }}</span>
          <span v-if="$slots.details" class="muted word-meta">{{ groups[word.category].name }} · {{ word.level }} · {{ reviewStatus(study.reviews.get(word.id)) }}</span>
        </div>
        <span v-if="study.reviews.get(word.id)?.lastAt != null" class="learned" aria-label="Повторено" role="img"><Check :size="18" /></span>
        <slot name="actions" :word="word" />
      </div>
      <slot name="details" :word="word" />
    </li>
  </ul>
</template>
