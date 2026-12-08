<script setup lang="ts">
import { X } from 'lucide-vue-next'
import { onMounted, reactive, ref } from 'vue'
import { articles, auxiliaries, categories, levels, persons, topics, type Word, type WordFields } from '../data'
import { saveWord } from '../database'

const props = defineProps<{ word?: Word; category?: WordFields['category']; topic?: WordFields['topic'] }>()
const emit = defineEmits<{ close: []; saved: [] }>()
const dialog = ref<HTMLDialogElement>()
const error = ref('')
const saving = ref(false)
const fields = reactive<WordFields & { present: NonNullable<WordFields['present']> }>({
  german: '', ukrainian: '', example: '', exampleTranslation: '',
  category: props.category ?? 'noun', level: 'A1', topic: props.topic, ...props.word,
  present: { ...props.word?.present },
})

onMounted(() => dialog.value?.showModal())

async function submit() {
  if (saving.value) return
  saving.value = true
  error.value = ''
  try {
    await saveWord(fields, props.word?.id)
    emit('saved')
    dialog.value?.close()
  } catch (reason) {
    error.value = reason instanceof Error ? reason.message : 'Не вдалося зберегти слово.'
  } finally {
    saving.value = false
  }
}
</script>

<template>
  <dialog ref="dialog" class="panel word-editor" aria-labelledby="word-editor-title" @close="emit('close')" @cancel="saving && $event.preventDefault()">
    <form class="editor-form" @submit.prevent="submit">
      <div class="flex items-center justify-between gap-3">
        <h2 id="word-editor-title">{{ word ? 'Редагувати слово' : 'Додати слово' }}</h2>
        <button type="button" class="icon-button" aria-label="Закрити" :disabled="saving" @click="dialog?.close()"><X :size="20" /></button>
      </div>
      <div class="form-grid">
        <label>Німецьке слово<input v-model="fields.german" lang="de" required autofocus /></label>
        <label>Український переклад<input v-model="fields.ukrainian" required /></label>
        <label>Частина мови
          <select v-model="fields.category">
            <option v-for="category in categories" :key="category.id" :value="category.id">{{ category.name }}</option>
          </select>
        </label>
        <label>Рівень
          <select v-model="fields.level"><option v-for="level in levels" :key="level">{{ level }}</option></select>
        </label>
        <label>Тема
          <select v-model="fields.topic">
            <option :value="undefined">Автоматично</option>
            <option v-for="topic in topics" :key="topic.id" :value="topic.id">{{ topic.name }}</option>
          </select>
        </label>
      </div>
      <div v-if="fields.category === 'noun'" class="form-grid">
        <label>Артикль
          <select v-model="fields.article" lang="de">
            <option :value="undefined" lang="uk">Не вказано</option>
            <option v-for="article in articles" :key="article">{{ article }}</option>
          </select>
        </label>
        <label>Множина<input v-model="fields.plural" lang="de" /></label>
      </div>
      <template v-if="fields.category === 'verb'">
        <fieldset class="verb-fields">
          <legend lang="de">Präsens</legend>
          <div class="form-grid">
            <label v-for="person in persons" :key="person" lang="de">{{ person }}<input v-model="fields.present[person]" /></label>
          </div>
        </fieldset>
        <div class="form-grid">
          <label lang="de">Präteritum<input v-model="fields.preterite" /></label>
          <label lang="de">Partizip II<input v-model="fields.participle" /></label>
          <label>Допоміжне дієслово
            <select v-model="fields.auxiliary" lang="de">
              <option :value="undefined" lang="uk">Не вказано</option>
              <option v-for="auxiliary in auxiliaries" :key="auxiliary">{{ auxiliary }}</option>
            </select>
          </label>
        </div>
      </template>
      <div v-if="fields.category === 'adjective'" class="form-grid">
        <label lang="de">Komparativ<input v-model="fields.comparative" /></label>
        <label lang="de">Superlativ<input v-model="fields.superlative" /></label>
      </div>
      <label>Приклад речення<textarea v-model="fields.example" lang="de" rows="2"></textarea></label>
      <label>Переклад прикладу<textarea v-model="fields.exampleTranslation" rows="2"></textarea></label>
      <p v-if="error" class="form-error" role="alert">{{ error }}</p>
      <div class="flex flex-wrap justify-end gap-2">
        <button type="button" class="button button-outline" :disabled="saving" @click="dialog?.close()">Скасувати</button>
        <button class="button button-primary" :disabled="saving">Зберегти</button>
      </div>
    </form>
  </dialog>
</template>
