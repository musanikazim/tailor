import i18n from 'i18next';
import { initReactI18next } from 'react-i18next';
import en from '@tailor/ui/i18n/en.json';
import ur from '@tailor/ui/i18n/ur.json';
import { textDirection, type Language } from '@tailor/rules';

const STORED_LANGUAGE = 'tailor.language';

/** Language before sign-in: the last one used on this device, else English (SHP-4). */
function initialLanguage(): Language {
  return localStorage.getItem(STORED_LANGUAGE) === 'ur' ? 'ur' : 'en';
}

void i18n.use(initReactI18next).init({
  resources: { en: { translation: en }, ur: { translation: ur } },
  lng: initialLanguage(),
  fallbackLng: 'en',
  interpolation: { escapeValue: false },
});

/** Switches text and mirrors the layout. Urdu runs right to left. */
export function applyLanguage(language: Language): void {
  localStorage.setItem(STORED_LANGUAGE, language);
  document.documentElement.lang = language;
  document.documentElement.dir = textDirection(language);
  void i18n.changeLanguage(language);
}

applyLanguage(initialLanguage());

export default i18n;
