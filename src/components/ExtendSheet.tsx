import { Modal, Pressable, StyleSheet, Text, View } from 'react-native';

import { EXTEND_BY, durationLabel, extended } from '@/lib/durations';
import { countdown, dateTime } from '@/lib/format';
import { usePreferences } from '@/lib/preferences';
import { fonts, makeStyles, shape, space, useTheme } from '@/theme';

import { BrandMark } from './BrandMark';
import { Button, Dim } from './ui';

/** Bottom sheet: give a running session more time, or end it now. */
export function ExtendSheet({
  title,
  until,
  now,
  onExtend,
  onEnd,
  onClose,
}: {
  title: string | null;
  until: number;
  now: number;
  onExtend: (newUntil: number) => void;
  onEnd: () => void;
  onClose: () => void;
}) {
  const { t, lang } = usePreferences();
  const s = useStyles();
  const { colors } = useTheme();
  return (
    <Modal visible={title !== null} transparent animationType="slide" onRequestClose={onClose}>
      <Pressable style={s.backdrop} onPress={onClose} accessibilityLabel={t('common.cancel')} />
      <View style={s.sheet}>
        <View style={s.head}>
          <BrandMark size={28} color={colors.primary} />
          <View style={s.flex}>
            <Text style={s.title} numberOfLines={1}>
              {t('session.extendTitle')}
            </Text>
            <Dim numberOfLines={1}>{title}</Dim>
          </View>
          <Text style={s.left}>{countdown(until, now)}</Text>
        </View>
        <View style={s.grid}>
          {EXTEND_BY.map((ms) => (
            <Pressable key={ms} onPress={() => onExtend(extended(until, ms))} style={({ pressed }) => [s.chip, pressed && s.pressed]}>
              <Text style={s.chipText}>+{durationLabel(t, ms)}</Text>
              <Text style={s.chipSub}>{t('session.endsAt', { time: dateTime(extended(until, ms), lang) })}</Text>
            </Pressable>
          ))}
        </View>
        <Button label={t('home.endSession')} variant="danger" onPress={onEnd} />
        <Button label={t('common.cancel')} variant="ghost" onPress={onClose} />
      </View>
    </Modal>
  );
}

const useStyles = makeStyles((c) =>
  StyleSheet.create({
    backdrop: { flex: 1, backgroundColor: '#0008' },
    sheet: {
      backgroundColor: c.surface,
      borderTopLeftRadius: shape.radius,
      borderTopRightRadius: shape.radius,
      padding: space.md + 4,
      paddingBottom: space.lg,
      gap: space.sm,
    },
    head: { flexDirection: 'row', alignItems: 'center', gap: 12, marginBottom: space.xs },
    flex: { flex: 1 },
    title: { fontFamily: fonts.bold, fontSize: 18, color: c.text },
    left: { fontFamily: fonts.bold, fontSize: 18, color: c.primary, fontVariant: ['tabular-nums'] },
    grid: { flexDirection: 'row', flexWrap: 'wrap', gap: space.sm, marginBottom: space.xs },
    chip: { backgroundColor: c.raised, borderRadius: shape.inner, paddingVertical: 10, paddingHorizontal: 12, width: '31.5%', gap: 2 },
    chipText: { fontFamily: fonts.bold, fontSize: 15, color: c.primary },
    chipSub: { fontFamily: fonts.regular, fontSize: 11, color: c.textDim },
    pressed: { opacity: 0.65 },
  }),
);
