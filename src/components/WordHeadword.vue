<script setup lang="ts">
import type { WordFields } from '../data'
defineProps<{ word: WordFields }>()
</script>

<template>
  <span lang="de">
    <span v-if="word.article" class="article" :data-article="word.article">{{ word.article }}</span>
    {{ word.german }}
  </span>
</template>
