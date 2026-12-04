import { getLocales } from 'expo-localization';

import { de } from './de';
import { en, type StringKey } from './en';
import { es } from './es';
import { fr } from './fr';
import { it } from './it';
import { ja } from './ja';
import { pt } from './pt';
import { ru } from './ru';
import { zh } from './zh';

/** The nine languages of the RaijinHub family. */
export const LANGUAGES = ['en', 'de', 'es', 'fr', 'it', 'pt', 'ja', 'zh', 'ru'] as const;
export type Language = (typeof LANGUAGES)[number];
export type LanguageSetting = Language | 'system';
export type { StringKey };

/** Names in their own language, for the picker. */
export const LANGUAGE_NAMES: Record<Language, string> = {
  en: 'English',
  de: 'Deutsch',
  es: 'Español',
  fr: 'Français',
  it: 'Italiano',
  pt: 'Português',
  ja: '日本語',
  zh: '中文',
  ru: 'Русский',
};

const tables: Record<Language, Record<StringKey, string>> = { en, de, es, fr, it, pt, ja, zh, ru };

export function systemLanguage(): Language {
  const code = getLocales()[0]?.languageCode ?? 'en';
  return (LANGUAGES as readonly string[]).includes(code) ? (code as Language) : 'en';
}

export type Translate = (key: StringKey, vars?: Record<string, string | number>) => string;

export function translator(lang: Language): Translate {
  const table = tables[lang];
  return (key, vars) => {
    let text = table[key] ?? en[key] ?? key;
    if (vars) for (const [k, v] of Object.entries(vars)) text = text.replaceAll(`{${k}}`, String(v));
    return text;
  };
}
