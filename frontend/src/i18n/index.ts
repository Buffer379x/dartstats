import i18n from 'i18next'
import { initReactI18next } from 'react-i18next'
import type { Locale } from '../api/types'
import de from './de.json'
import en from './en.json'

export function detectLocale(): Locale {
  return navigator.language.toLowerCase().startsWith('de') ? 'de' : 'en'
}

void i18n.use(initReactI18next).init({
  resources: { de: { translation: de }, en: { translation: en } },
  lng: detectLocale(),
  fallbackLng: 'en',
  interpolation: { escapeValue: false },
})

const announce = (language: string) => {
  document.documentElement.lang = language
}
i18n.on('languageChanged', announce)
// The first one is chosen before anybody listens.
announce(i18n.language)

export default i18n
