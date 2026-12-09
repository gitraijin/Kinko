import { router } from 'expo-router';
import { type ReactNode, useState } from 'react';
import {
  ActivityIndicator,
  KeyboardAvoidingView,
  Pressable,
  RefreshControl,
  ScrollView,
  StyleSheet,
  Switch,
  Text,
  TextInput,
  type TextInputProps,
  type TextProps,
  View,
  type ViewStyle,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { useT } from '@/lib/preferences';
import { fonts, makeStyles, shape, space, type ThemeColors, useTheme } from '@/theme';

import { BrandMark } from './BrandMark';

/* Kumo: filled surfaces, no outlines, pills, Space Grotesk. */

export function Screen({
  children,
  scroll = true,
  footer,
  onRefresh,
}: {
  children: ReactNode;
  scroll?: boolean;
  footer?: ReactNode;
  /** Pull down to reload. */
  onRefresh?: () => Promise<unknown>;
}) {
  const s = useStyles();
  const { colors } = useTheme();
  const [refreshing, setRefreshing] = useState(false);
  const refresh = onRefresh
    ? () => {
        setRefreshing(true);
        onRefresh().finally(() => setRefreshing(false));
      }
    : undefined;
  return (
    <SafeAreaView style={s.screen} edges={['top', 'bottom']}>
      <KeyboardAvoidingView style={s.fill} behavior="padding">
        {scroll ? (
          <ScrollView
            contentContainerStyle={s.content}
            keyboardShouldPersistTaps="handled"
            refreshControl={
              refresh ? (
                <RefreshControl
                  refreshing={refreshing}
                  onRefresh={refresh}
                  tintColor={colors.primary}
                  colors={[colors.primary]}
                  progressBackgroundColor={colors.surface}
                />
              ) : undefined
            }>
            {children}
          </ScrollView>
        ) : (
          <View style={[s.content, s.fill]}>{children}</View>
        )}
        {footer ? <View style={s.footer}>{footer}</View> : null}
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}

/** "‹ [vault] Title" with an optional action on the right. */
export function Header({ title, back = true, right }: { title: string; back?: boolean; right?: ReactNode }) {
  const s = useStyles();
  const { colors } = useTheme();
  const t = useT();
  return (
    <View style={s.header}>
      {back ? (
        <Pressable
          onPress={() => (router.canGoBack() ? router.back() : router.replace('/'))}
          hitSlop={12}
          accessibilityLabel={t('common.back')}>
          <Text style={s.headerBack}>‹</Text>
        </Pressable>
      ) : null}
      <BrandMark size={28} color={colors.primary} />
      <Text style={s.headerTitle} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.6}>
        {title}
      </Text>
      {right}
    </View>
  );
}

export function Card({ label, children, style, right }: { label?: string; children: ReactNode; style?: ViewStyle; right?: ReactNode }) {
  const s = useStyles();
  return (
    <View style={[s.card, style]}>
      {label || right ? (
        <View style={s.cardHead}>
          {label ? <Label style={s.flexShrink}>{label}</Label> : <View />}
          {right}
        </View>
      ) : null}
      {children}
    </View>
  );
}

/** A tappable row: icon, title and subtitle, something on the right. */
export function Row({
  left,
  title,
  subtitle,
  right,
  onPress,
  danger = false,
  titleLines = 1,
}: {
  left?: ReactNode;
  titleLines?: number;
  title: string;
  subtitle?: string;
  right?: ReactNode;
  onPress?: () => void;
  danger?: boolean;
}) {
  const s = useStyles();
  const { colors } = useTheme();
  const body = (
    <>
      {left}
      <View style={s.rowText}>
        <Text style={[s.rowTitle, danger && { color: colors.danger }]} numberOfLines={titleLines}>
          {title}
        </Text>
        {subtitle ? (
          <Text style={s.rowSubtitle} numberOfLines={2}>
            {subtitle}
          </Text>
        ) : null}
      </View>
      {right ?? (onPress ? <Text style={s.chevron}>›</Text> : null)}
    </>
  );
  return onPress ? (
    <Pressable onPress={onPress} style={({ pressed }) => [s.row, pressed && s.pressed]} accessibilityRole="button">
      {body}
    </Pressable>
  ) : (
    <View style={s.row}>{body}</View>
  );
}

export function ToggleRow({
  title,
  subtitle,
  value,
  onChange,
}: {
  title: string;
  subtitle?: string;
  value: boolean;
  onChange: (v: boolean) => void;
}) {
  const { colors } = useTheme();
  return (
    <Row
      title={title}
      subtitle={subtitle}
      onPress={() => onChange(!value)}
      right={
        <Switch
          value={value}
          onValueChange={onChange}
          trackColor={{ false: colors.raised, true: colors.primary }}
          thumbColor={value ? colors.onPrimary : colors.textDim}
        />
      }
    />
  );
}

export function Txt({ style, ...props }: TextProps) {
  const s = useStyles();
  return <Text {...props} style={[s.text, style]} />;
}

export function Dim({ style, ...props }: TextProps) {
  const s = useStyles();
  return <Text {...props} style={[s.dim, style]} />;
}

export function Title({ style, ...props }: TextProps) {
  const s = useStyles();
  return <Text {...props} style={[s.title, style]} />;
}

export function Label({ style, ...props }: TextProps) {
  const s = useStyles();
  return <Text {...props} style={[s.label, style]} />;
}

export function ErrorText({ children }: { children: ReactNode }) {
  const s = useStyles();
  if (!children) return null;
  return <Text style={s.error}>{children}</Text>;
}

export function Spacer({ size = space.md }: { size?: number }) {
  return <View style={{ height: size }} />;
}

export function Badge({ label, color }: { label: string; color?: string }) {
  const s = useStyles();
  const { colors } = useTheme();
  const c = color ?? colors.primary;
  return (
    <View style={[s.badge, { backgroundColor: c + '26' }]}>
      <Text style={[s.badgeText, { color: c }]}>{label}</Text>
    </View>
  );
}

type Variant = 'primary' | 'secondary' | 'ghost' | 'danger';

export function Button({
  label,
  onPress,
  variant = 'primary',
  disabled = false,
  loading = false,
  style,
}: {
  label: string;
  onPress: () => void;
  variant?: Variant;
  disabled?: boolean;
  loading?: boolean;
  style?: ViewStyle;
}) {
  const s = useStyles();
  const { colors } = useTheme();
  const p = palette(colors)[variant];
  const inactive = disabled || loading;
  return (
    <Pressable
      onPress={onPress}
      disabled={inactive}
      accessibilityRole="button"
      accessibilityState={{ disabled: inactive }}
      style={({ pressed }) => [s.button, { backgroundColor: p.bg }, pressed && s.pressed, inactive && s.disabled, style]}>
      {loading ? (
        <ActivityIndicator color={p.fg} />
      ) : (
        <Text style={[s.buttonLabel, { color: p.fg }]} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.7}>
          {label}
        </Text>
      )}
    </Pressable>
  );
}

function palette(c: ThemeColors): Record<Variant, { bg: string; fg: string }> {
  return {
    primary: { bg: c.primary, fg: c.onPrimary },
    secondary: { bg: c.surface, fg: c.primary },
    ghost: { bg: c.surface, fg: c.text },
    danger: { bg: c.surface, fg: c.danger },
  };
}

export function Input({ style, ...props }: TextInputProps) {
  const s = useStyles();
  const { colors } = useTheme();
  return (
    <TextInput
      placeholderTextColor={colors.textFaint}
      selectionColor={colors.primary}
      autoCapitalize="none"
      autoCorrect={false}
      {...props}
      style={[s.input, props.multiline && s.inputMultiline, style]}
    />
  );
}

export function Segmented<T extends string>({
  options,
  value,
  onChange,
}: {
  options: { value: T; label: string }[];
  value: T;
  onChange: (v: T) => void;
}) {
  const s = useStyles();
  return (
    <View style={s.segmented}>
      {options.map((o) => {
        const active = o.value === value;
        return (
          <Pressable
            key={o.value}
            onPress={() => onChange(o.value)}
            style={[s.segment, active && s.segmentActive]}
            accessibilityRole="tab"
            accessibilityState={{ selected: active }}>
            <Text style={[s.segmentLabel, active && s.segmentLabelActive]} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.75}>
              {o.label}
            </Text>
          </Pressable>
        );
      })}
    </View>
  );
}

export function Chips<T extends string>({
  options,
  value,
  onChange,
}: {
  options: { value: T; label: string }[];
  value: T;
  onChange: (v: T) => void;
}) {
  const s = useStyles();
  return (
    <View style={s.chips}>
      {options.map((o) => {
        const active = o.value === value;
        return (
          <Pressable
            key={o.value}
            onPress={() => onChange(o.value)}
            style={[s.chip, active && s.chipActive]}
            accessibilityRole="radio"
            accessibilityState={{ selected: active }}>
            <Text style={[s.chipLabel, active && s.chipLabelActive]}>{o.label}</Text>
          </Pressable>
        );
      })}
    </View>
  );
}

/** Round icon button for header actions. */
export function IconButton({ glyph, onPress, label }: { glyph: string; onPress: () => void; label: string }) {
  const s = useStyles();
  return (
    <Pressable onPress={onPress} hitSlop={8} accessibilityLabel={label} style={({ pressed }) => [s.iconButton, pressed && s.pressed]}>
      <Text style={s.iconGlyph}>{glyph}</Text>
    </Pressable>
  );
}

const useStyles = makeStyles((c) =>
  StyleSheet.create({
    screen: { flex: 1, backgroundColor: c.bg },
    fill: { flex: 1 },
    flexShrink: { flexShrink: 1 },
    content: { padding: space.md, gap: space.md, paddingBottom: space.xl },
    footer: { paddingHorizontal: space.md, paddingBottom: space.md, paddingTop: space.sm, gap: space.sm, backgroundColor: c.bg },

    header: { flexDirection: 'row', alignItems: 'center', gap: 10, paddingVertical: space.sm },
    headerBack: { fontSize: 32, lineHeight: 34, color: c.primary, fontFamily: fonts.bold, paddingRight: 2 },
    headerTitle: { flex: 1, fontSize: 24, fontFamily: fonts.bold, color: c.text },

    card: { backgroundColor: c.surface, borderRadius: shape.radius, padding: space.md + 4, gap: space.sm },
    cardHead: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: space.xs },

    row: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 10, minHeight: 52 },
    rowText: { flex: 1, gap: 2 },
    rowTitle: { fontFamily: fonts.medium, fontSize: 16, color: c.text },
    rowSubtitle: { fontFamily: fonts.regular, fontSize: 13, color: c.textDim, lineHeight: 18 },
    chevron: { fontSize: 24, color: c.textFaint, fontFamily: fonts.regular },
    pressed: { opacity: 0.65 },
    disabled: { opacity: 0.35 },

    text: { fontFamily: fonts.regular, fontSize: 15, lineHeight: 22, color: c.text },
    dim: { fontFamily: fonts.regular, fontSize: 14, lineHeight: 20, color: c.textDim },
    title: { fontFamily: fonts.bold, fontSize: 26, lineHeight: 34, color: c.text },
    label: { fontFamily: fonts.bold, fontSize: 12, letterSpacing: 1.2, textTransform: 'uppercase', color: c.textDim },
    error: { fontFamily: fonts.medium, fontSize: 14, color: c.danger },

    badge: { borderRadius: shape.pill, paddingHorizontal: 10, paddingVertical: 3 },
    badgeText: { fontFamily: fonts.bold, fontSize: 12 },

    button: {
      borderRadius: shape.pill,
      paddingVertical: 12,
      paddingHorizontal: space.md,
      alignItems: 'center',
      justifyContent: 'center',
      minHeight: 52,
    },
    buttonLabel: { fontFamily: fonts.bold, fontSize: 16, textAlign: 'center' },

    input: {
      fontFamily: fonts.regular,
      fontSize: 16,
      color: c.text,
      backgroundColor: c.raised,
      borderRadius: shape.inner,
      paddingHorizontal: space.md,
      paddingVertical: 12,
    },
    inputMultiline: { minHeight: 96, textAlignVertical: 'top' },

    segmented: { flexDirection: 'row', backgroundColor: c.raised, borderRadius: shape.pill, padding: 4 },
    segment: { flex: 1, paddingVertical: 10, paddingHorizontal: 6, alignItems: 'center', borderRadius: shape.pill },
    segmentActive: { backgroundColor: c.primary },
    segmentLabel: { fontFamily: fonts.bold, fontSize: 14, color: c.textDim },
    segmentLabelActive: { color: c.onPrimary },

    chips: { flexDirection: 'row', flexWrap: 'wrap', gap: space.sm },
    chip: { backgroundColor: c.raised, borderRadius: shape.pill, paddingVertical: 8, paddingHorizontal: 14 },
    chipActive: { backgroundColor: c.primary },
    chipLabel: { fontFamily: fonts.medium, fontSize: 14, color: c.textDim },
    chipLabelActive: { color: c.onPrimary },

    iconButton: { width: 42, height: 42, borderRadius: 21, backgroundColor: c.surface, alignItems: 'center', justifyContent: 'center' },
    iconGlyph: { fontSize: 20, color: c.text, fontFamily: fonts.medium },
  }),
);
