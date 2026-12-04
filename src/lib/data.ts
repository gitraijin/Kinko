import { useFocusEffect } from 'expo-router';
import { useCallback, useState } from 'react';

/** Loads native data when the screen gains focus (and on reload()). */
/** `key`: reload when it changes (e.g. the route parameter). */
export function useLoad<T>(load: () => Promise<T>, key = ''): { data: T | undefined; reload: () => void; error: string | null } {
  const [data, setData] = useState<T>();
  const [error, setError] = useState<string | null>(null);
  const run = useCallback(() => {
    load()
      .then((v) => {
        setData(v);
        setError(null);
      })
      .catch((e: unknown) => setError(e instanceof Error ? e.message : String(e)));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key]);
  useFocusEffect(run);
  return { data, reload: run, error };
}

export function errorText(e: unknown): string {
  return e instanceof Error ? e.message : String(e);
}
