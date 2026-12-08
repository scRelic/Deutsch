<script setup lang="ts">
import { computed } from 'vue'
import { persons, topics, type Word } from '../data'
import { packAttribution, wordSource, wordTopic } from '../wordPacks'

const props = defineProps<{ word: Word; expanded?: boolean }>()
const dateFormat = new Intl.DateTimeFormat('uk', { dateStyle: 'medium' })
const topic = computed(() => topics.find(({ id }) => id === wordTopic(props.word)))
const source = computed(() => wordSource(props.word))
const grammar = computed(() => {
  const { plural, present, preterite, participle, auxiliary, comparative, superlative } = props.word
  const conjugation = persons.flatMap((person) => present?.[person] ? [`${person} ${present[person]}`] : []).join(' · ')
  return [
    { label: 'Множина', value: plural },
    { label: 'Präsens', value: conjugation },
    { label: 'Präteritum', value: preterite },
    { label: 'Partizip II', value: participle },
    { label: 'Допоміжне дієслово', value: auxiliary },
    { label: 'Komparativ', value: comparative },
    { label: 'Superlativ', value: superlative },
  ].filter(({ value }) => value)
})
</script>

<template>
  <details class="word-details" :open="expanded">
    <summary>Докладніше<span class="sr-only"> про {{ word.german }}</span></summary>
    <dl v-if="grammar.length" class="grammar-list">
      <div v-for="{ label, value } in grammar" :key="label">
        <dt>{{ label }}</dt>
        <dd lang="de">{{ value }}</dd>
      </div>
    </dl>
    <div v-if="word.example || word.exampleTranslation" class="word-example">
      <p v-if="word.example" lang="de">{{ word.example }}</p>
      <p v-if="word.exampleTranslation" class="muted">{{ word.exampleTranslation }}</p>
    </div>
    <p v-if="!expanded" class="muted">Додано <time :datetime="word.createdAt">{{ dateFormat.format(new Date(word.createdAt)) }}</time></p>
    <p v-if="!expanded && topic" class="muted">{{ topic.name }}</p>
    <p v-if="!expanded && source" class="muted"><a class="underline" :href="source">Wiktionary</a> · <a class="underline" :href="packAttribution.licenseUrl">{{ packAttribution.license }}</a></p>
    <slot />
  </details>
</template>
