import { useEffect, useState } from 'react';
import { Animated, Easing, Pressable, StyleSheet, Text, View } from 'react-native';

import { ENDING_SOON, HOUR } from '@/lib/durations';
import { countdown } from '@/lib/format';
import { useT } from '@/lib/preferences';
import { fonts, makeStyles, shape, useTheme } from '@/theme';

import { BrandMark } from './BrandMark';

/**
 * Highlighted countdown of a session that runs out (allowed for an hour, a
 * day). Shortly before the end it pulses and, with `onExtend`, a button with
 * the Kinko mark pops up on its left that adds an hour. Tapping the timer
 * (`onPress`) opens the full choice.
 */
export function SessionTimer({
  until,
  now,
  small = false,
  rejected = false,
  onPress,
  onExtend,
}: {
  until: number;
  now: number;
  small?: boolean;
  rejected?: boolean;
  onPress?: () => void;
  onExtend?: (ms: number) => void;
}) {
  const s = useStyles();
  const t = useT();
  const { colors } = useTheme();
  const soon = !rejected && until - now < ENDING_SOON;
  const [pulse] = useState(() => new Animated.Value(0));
  const [pop] = useState(() => new Animated.Value(0));

  useEffect(() => {
    if (!soon) {
      pulse.setValue(0);
      pop.setValue(0);
      return;
    }
    const loop = Animated.loop(
      Animated.sequence([
        Animated.timing(pulse, { toValue: 1, duration: 550, easing: Easing.out(Easing.quad), useNativeDriver: true }),
        Animated.timing(pulse, { toValue: 0, duration: 650, easing: Easing.in(Easing.quad), useNativeDriver: true }),
      ]),
    );
    loop.start();
    Animated.spring(pop, { toValue: 1, friction: 5, tension: 120, useNativeDriver: true }).start();
    return () => loop.stop();
  }, [soon, pulse, pop]);

  const timerStyle = soon
    ? {
        transform: [{ scale: pulse.interpolate({ inputRange: [0, 1], outputRange: [1, 1.12] }) }],
        opacity: pulse.interpolate({ inputRange: [0, 1], outputRange: [1, 0.75] }),
      }
    : null;

  const pill = (
    <Animated.View style={[s.pill, small && s.pillSmall, rejected ? s.rejected : soon ? s.soon : null, timerStyle]}>
      <Text style={[s.glyph, small && s.textSmall, rejected && s.rejectedText]}>⏱</Text>
      <Text style={[s.text, small && s.textSmall, rejected && s.rejectedText]}>{countdown(until, now)}</Text>
    </Animated.View>
  );

  return (
    <View style={s.wrap}>
      {soon && onExtend ? (
        <Animated.View style={{ transform: [{ scale: pop }], opacity: pop }}>
          <Pressable
            onPress={() => onExtend(HOUR)}
            hitSlop={6}
            accessibilityLabel={t('session.extend')}
            style={({ pressed }) => [s.extend, pressed && s.pressed]}>
            <BrandMark size={small ? 14 : 18} color={colors.onPrimary} />
            <Text style={[s.extendText, small && s.textSmall]}>+{t('dur.hShort', { n: 1 })}</Text>
          </Pressable>
        </Animated.View>
      ) : null}
      {onPress ? (
        <Pressable onPress={onPress} hitSlop={6} accessibilityLabel={t('session.extendTitle')}>
          {pill}
        </Pressable>
      ) : (
        pill
      )}
    </View>
  );
}

const useStyles = makeStyles((c) =>
  StyleSheet.create({
    wrap: { flexDirection: 'row', alignItems: 'center', gap: 6 },
    pill: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 5,
      backgroundColor: c.primary,
      borderRadius: shape.pill,
      paddingHorizontal: 12,
      paddingVertical: 5,
    },
    pillSmall: { paddingHorizontal: 8, paddingVertical: 2, gap: 3 },
    soon: { backgroundColor: c.warning },
    rejected: { backgroundColor: c.danger + '26' },
    glyph: { fontSize: 13, color: c.onPrimary },
    text: { fontFamily: fonts.bold, fontSize: 15, color: c.onPrimary, fontVariant: ['tabular-nums'] },
    textSmall: { fontSize: 12 },
    rejectedText: { color: c.danger },
    extend: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 5,
      backgroundColor: c.primary,
      borderRadius: shape.pill,
      paddingHorizontal: 10,
      paddingVertical: 5,
    },
    extendText: { fontFamily: fonts.bold, fontSize: 13, color: c.onPrimary },
    pressed: { opacity: 0.65 },
  }),
);
