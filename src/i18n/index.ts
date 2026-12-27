import { getLocales } from 'expo-localization';

import { cs } from './cs';
import { de } from './de';
import { el } from './el';
import { en, type StringKey } from './en';
import { es } from './es';
import { fr } from './fr';
import { hi } from './hi';
import { hr } from './hr';
import { id } from './id';
import { it } from './it';
import { ja } from './ja';
import { ko } from './ko';
import { nl } from './nl';
import { pl } from './pl';
import { pt } from './pt';
import { ru } from './ru';
import { sv } from './sv';
import { tr } from './tr';
import { uk } from './uk';
import { vi } from './vi';
import { zh } from './zh';

/** The 21 languages of the RaijinHub family. */
export const LANGUAGES = [
  'en', 'de', 'es', 'fr', 'it', 'pt', 'nl', 'sv', 'hr', 'cs', 'pl',
  'ru', 'uk', 'el', 'tr', 'hi', 'id', 'vi', 'ja', 'ko', 'zh',
] as const;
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
  nl: 'Nederlands',
  sv: 'Svenska',
  hr: 'Hrvatski',
  cs: 'Čeština',
  pl: 'Polski',
  ru: 'Русский',
  uk: 'Українська',
  el: 'Ελληνικά',
  tr: 'Türkçe',
  hi: 'हिन्दी',
  id: 'Bahasa Indonesia',
  vi: 'Tiếng Việt',
  ja: '日本語',
  ko: '한국어',
  zh: '中文',
};

const tables: Record<Language, Record<StringKey, string>> = { en, de, es, fr, it, pt, nl, sv, hr, cs, pl, ru, uk, el, tr, hi, id, vi, ja, ko, zh };

export function systemLanguage(): Language {
  let code = getLocales()[0]?.languageCode ?? 'en';
  if (code === 'in') code = 'id'; // Java's old name for Indonesian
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
