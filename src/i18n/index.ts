import { getLocales } from 'expo-localization';

import { de } from './de';
import { en, type StringKey } from './en';

export type Language = 'en' | 'de';
export type LanguageSetting = Language | 'system';
export type { StringKey };

const tables: Record<Language, Record<StringKey, string>> = { en, de };

export function systemLanguage(): Language {
  const code = getLocales()[0]?.languageCode;
  return code === 'de' ? 'de' : 'en';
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
