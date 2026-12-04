import * as SecureStore from 'expo-secure-store';
import { createContext, type ReactNode, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import { useColorScheme } from 'react-native';

import { DEFAULT_THEME, readableOn, type Theme, type ThemeColors, type ThemeName, themes } from './index';

const KEY = 'kinko.theme.v1';

/** manual: always `name`; system: follows the phone (`dark` / `light`). */
export type ThemeSettings = {
  mode: 'manual' | 'system';
  name: ThemeName;
  dark: ThemeName;
  light: ThemeName;
  accent: string | null;
};

function defaults(): ThemeSettings {
  return { mode: 'manual', name: DEFAULT_THEME, dark: DEFAULT_THEME, light: 'light', accent: null };
}

const isName = (v: unknown): v is ThemeName => typeof v === 'string' && v in themes;

function sanitize(raw: unknown): ThemeSettings {
  const d = defaults();
  const v = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>;
  return {
    mode: v.mode === 'system' ? 'system' : 'manual',
    name: isName(v.name) ? v.name : d.name,
    dark: isName(v.dark) && themes[v.dark].dark ? v.dark : d.dark,
    light: isName(v.light) && !themes[v.light].dark ? v.light : d.light,
    accent: typeof v.accent === 'string' && /^#[0-9a-f]{6}$/i.test(v.accent) ? v.accent : null,
  };
}

type ThemeContextValue = Theme & {
  settings: ThemeSettings;
  updateSettings: (patch: Partial<ThemeSettings>) => void;
  loaded: boolean;
};

const ThemeContext = createContext<ThemeContextValue | null>(null);

export function ThemeProvider({ children }: { children: ReactNode }) {
  const [settings, setSettings] = useState<ThemeSettings>(defaults);
  const [loaded, setLoaded] = useState(false);
  const scheme = useColorScheme();

  useEffect(() => {
    SecureStore.getItemAsync(KEY)
      .then((saved) => setSettings(sanitize(saved ? JSON.parse(saved) : null)))
      .catch(() => {})
      .finally(() => setLoaded(true));
  }, []);

  const updateSettings = useCallback((patch: Partial<ThemeSettings>) => {
    setSettings((current) => {
      const next = sanitize({ ...current, ...patch });
      SecureStore.setItemAsync(KEY, JSON.stringify(next)).catch(() => {});
      return next;
    });
  }, []);

  const active: ThemeName = settings.mode === 'system' ? (scheme === 'light' ? settings.light : settings.dark) : settings.name;

  const colors = useMemo<ThemeColors>(() => {
    const base = themes[active].colors;
    return settings.accent ? { ...base, primary: settings.accent, onPrimary: readableOn(settings.accent) } : base;
  }, [active, settings.accent]);

  const value = useMemo(
    () => ({ ...themes[active], colors, settings, updateSettings, loaded }),
    [active, colors, settings, updateSettings, loaded],
  );
  return <ThemeContext.Provider value={value}>{children}</ThemeContext.Provider>;
}

export function useTheme(): ThemeContextValue {
  const ctx = useContext(ThemeContext);
  if (!ctx) throw new Error('useTheme must be used inside <ThemeProvider>');
  return ctx;
}

/**
 * Theme-aware StyleSheet, built once per color set:
 *   const useStyles = makeStyles((c) => StyleSheet.create({ box: { backgroundColor: c.surface } }));
 */
export function makeStyles<T>(factory: (colors: ThemeColors) => T) {
  const cache = new WeakMap<ThemeColors, T>();
  return function useStyles(): T {
    const { colors } = useTheme();
    let styles = cache.get(colors);
    if (!styles) {
      styles = factory(colors);
      cache.set(colors, styles);
    }
    return styles;
  };
}
