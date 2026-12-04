import { useState } from 'react';
import { Image, StyleSheet, Text, View } from 'react-native';

import type { Profile } from '@/lib/profiles';
import { fonts, useTheme } from '@/theme';

/** Nostr profile picture, or the first letter of the name on a gold circle. */
export function Avatar({ name, profile, size = 44, filled = true }: { name: string; profile?: Profile; size?: number; filled?: boolean }) {
  const { colors } = useTheme();
  const [failed, setFailed] = useState<string | null>(null);
  const picture = profile?.picture && failed !== profile.picture ? profile.picture : null;
  const style = { width: size, height: size, borderRadius: size / 2 };
  if (picture) {
    return <Image source={{ uri: picture }} style={[style, { backgroundColor: colors.raised }]} onError={() => setFailed(picture)} />;
  }
  return (
    <View style={[styles.letter, style, { backgroundColor: filled ? colors.primary : colors.raised }]}>
      <Text style={[styles.text, { fontSize: size * 0.45, color: filled ? colors.onPrimary : colors.primary }]}>
        {(name || '?').slice(0, 1).toUpperCase()}
      </Text>
    </View>
  );
}

const styles = StyleSheet.create({
  letter: { alignItems: 'center', justifyContent: 'center' },
  text: { fontFamily: fonts.bold },
});
