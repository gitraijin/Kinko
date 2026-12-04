import { useEffect, useState } from 'react';
import { Image, StyleSheet, Text, View } from 'react-native';

import { signer } from '@signer';
import { fonts, useTheme } from '@/theme';

const cache = new Map<string, string | null>();

/** The installed app's launcher icon, or its first letter (web apps, removed apps). */
export function AppIcon({ appKey, name, size = 44 }: { appKey: string; name: string; size?: number }) {
  const { colors } = useTheme();
  const [icon, setIcon] = useState<string | null | undefined>(cache.get(appKey));

  useEffect(() => {
    if (cache.has(appKey) || appKey.startsWith('web:')) return;
    let alive = true;
    signer()
      .getAppInfo(appKey)
      .then((info) => {
        cache.set(appKey, info?.icon ?? null);
        if (alive) setIcon(info?.icon ?? null);
      })
      .catch(() => cache.set(appKey, null));
    return () => {
      alive = false;
    };
  }, [appKey]);

  const radius = size * 0.32;
  if (icon) return <Image source={{ uri: icon }} style={{ width: size, height: size, borderRadius: radius }} />;
  return (
    <View style={[styles.letter, { width: size, height: size, borderRadius: radius, backgroundColor: colors.raised }]}>
      <Text style={[styles.letterText, { color: colors.primary, fontSize: size * 0.45 }]}>{(name || '?').slice(0, 1).toUpperCase()}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  letter: { alignItems: 'center', justifyContent: 'center' },
  letterText: { fontFamily: fonts.bold },
});
