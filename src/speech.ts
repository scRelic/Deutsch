import { onBeforeUnmount, ref } from 'vue'

export function supportsGermanSpeech() {
  return Boolean(window.speechSynthesis && typeof SpeechSynthesisUtterance !== 'undefined')
}

export function useGermanSpeech() {
  const error = ref('')
  let request = 0

  function speak(text: string) {
    error.value = ''
    const active = ++request
    const report = (message: string) => {
      if (request === active) error.value = message
    }
    if (!supportsGermanSpeech()) {
      report('Цей браузер не підтримує озвучування.')
      return
    }
    try {
      const speech = window.speechSynthesis
      speech.cancel()
      const utterance = new SpeechSynthesisUtterance(text)
      utterance.lang = 'de-DE'
      const voice = speech.getVoices().find(({ lang }) => lang.toLowerCase() === 'de-de')
      if (voice) utterance.voice = voice
      utterance.onerror = (event) => {
        if (event.error !== 'canceled' && event.error !== 'interrupted') report('Не вдалося озвучити текст. Перевірте, чи доступний німецький голос.')
      }
      speech.speak(utterance)
    } catch {
      report('Озвучування недоступне.')
    }
  }

  function reset() {
    request++
    error.value = ''
    window.speechSynthesis?.cancel()
  }

  onBeforeUnmount(reset)
  return { speak, error, reset }
}
