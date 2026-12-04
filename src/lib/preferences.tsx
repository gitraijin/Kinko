import * as SecureStore from 'expo-secure-store';
import { createContext, type ReactNode, useCallback, useContext, useEffect, useMemo, useState } from 'react';

import { type Language, type LanguageSetting, systemLanguage, type Translate, translator } from '@/i18n';

const KEY = 'kinko.prefs.v1';

export type Preferences = {
  language: LanguageSetting;
  /** Device lock to open the app. */
  lockApp: boolean;
  /** Device lock before an approval in the signing screen. */
  lockApprovals: boolean;
};

const DEFAULTS: Preferences = { language: 'system', lockApp: false, lockApprovals: false };

type Value = Preferences & {
  loaded: boolean;
  lang: Language;
  t: Translate;
  update: (patch: Partial<Preferences>) => void;
};

const Ctx = createContext<Value | null>(null);

function sanitize(raw: unknown): Preferences {
  const v = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>;
  return {
    language: v.language === 'en' || v.language === 'de' ? v.language : 'system',
    lockApp: v.lockApp === true,
    lockApprovals: v.lockApprovals === true,
  };
}

export function PreferencesProvider({ children }: { children: ReactNode }) {
  const [prefs, setPrefs] = useState<Preferences>(DEFAULTS);
  const [loaded, setLoaded] = useState(false);

  useEffect(() => {
    SecureStore.getItemAsync(KEY)
      .then((saved) => setPrefs(sanitize(saved ? JSON.parse(saved) : null)))
      .catch(() => {})
      .finally(() => setLoaded(true));
  }, []);

  const update = useCallback((patch: Partial<Preferences>) => {
    setPrefs((current) => {
      const next = sanitize({ ...current, ...patch });
      SecureStore.setItemAsync(KEY, JSON.stringify(next)).catch(() => {});
      return next;
    });
  }, []);

  const lang = prefs.language === 'system' ? systemLanguage() : prefs.language;
  const value = useMemo(() => ({ ...prefs, loaded, lang, t: translator(lang), update }), [prefs, loaded, lang, update]);
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

export function usePreferences(): Value {
  const ctx = useContext(Ctx);
  if (!ctx) throw new Error('usePreferences must be used inside <PreferencesProvider>');
  return ctx;
}

export function useT(): Translate {
  return usePreferences().t;
}
