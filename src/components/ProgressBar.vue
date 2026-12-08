<script setup lang="ts">
defineProps<{ value: number; max: number; label: string }>()
</script>

<template>
  <progress class="progress-track" :value="value" :max="max" :aria-label="label">{{ value }} / {{ max }}</progress>
</template>
