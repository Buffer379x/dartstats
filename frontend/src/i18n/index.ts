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

i18n.on('languageChanged', (language) => {
  document.documentElement.lang = language
})

export default i18n
