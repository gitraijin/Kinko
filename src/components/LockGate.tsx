import { type ReactNode, useEffect, useRef, useState } from 'react';
import { AppState, StyleSheet, View } from 'react-native';

import { authenticate } from '@/lib/auth';
import { usePreferences } from '@/lib/preferences';
import { makeStyles, space, useTheme } from '@/theme';

import { BrandMark } from './BrandMark';
import { Button, Title } from './ui';

/** Covers the app until the device lock confirms; locks again in the background. */
export function LockGate({ children }: { children: ReactNode }) {
  const { lockApp, t } = usePreferences();
  const { colors } = useTheme();
  const s = useStyles();
  const [unlocked, setUnlocked] = useState(false);
  const asking = useRef(false);

  const unlock = async () => {
    if (asking.current) return;
    asking.current = true;
    const ok = await authenticate(t('lock.prompt'));
    asking.current = false;
    if (ok) setUnlocked(true);
  };

  useEffect(() => {
    const sub = AppState.addEventListener('change', (state) => {
      // The fingerprint dialog itself sends the app to "background" on some phones.
      if (state === 'background' && !asking.current) setUnlocked(false);
    });
    return () => sub.remove();
  }, []);

  useEffect(() => {
    if (!lockApp || unlocked || asking.current) return;
    asking.current = true;
    authenticate(t('lock.prompt')).then((ok) => {
      asking.current = false;
      if (ok) setUnlocked(true);
    });
  }, [lockApp, unlocked, t]);

  if (!lockApp || unlocked) return <>{children}</>;
  return (
    <View style={s.cover}>
      <BrandMark size={96} color={colors.primary} />
      <Title>{t('lock.title')}</Title>
      <Button label={t('lock.unlock')} onPress={unlock} style={s.button} />
    </View>
  );
}

const useStyles = makeStyles((c) =>
  StyleSheet.create({
    cover: { flex: 1, backgroundColor: c.bg, alignItems: 'center', justifyContent: 'center', gap: space.lg, padding: space.lg },
    button: { alignSelf: 'stretch' },
  }),
);
