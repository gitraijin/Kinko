import { useEffect, useState } from 'react';
import { Modal, Pressable, StyleSheet, View } from 'react-native';

import { deviceAuthenticate, hasDeviceLock } from '@/lib/auth';
import { checkPin, lockedUntil, PIN_MAX, PIN_MIN, type PinRequest, registerPinPrompt } from '@/lib/pin';
import { useT } from '@/lib/preferences';
import { fonts, makeStyles, space, useTheme } from '@/theme';

import { BrandMark } from './BrandMark';
import { Button, Dim, Title, Txt } from './ui';

/** Kinko's PIN pad, shown over everything when authenticate() needs the PIN. */
export function PinPrompt() {
  const t = useT();
  const s = useStyles();
  const { colors } = useTheme();
  const [req, setReq] = useState<PinRequest | null>(null);
  const [pin, setPin] = useState('');
  const [first, setFirst] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [bio, setBio] = useState(false);
  const [until, setUntil] = useState(0);
  const [now, setNow] = useState(() => Date.now());

  useEffect(
    () =>
      registerPinPrompt((r) => {
        setReq(r);
        setPin('');
        setFirst(null);
        setError(null);
        lockedUntil().then(setUntil);
        hasDeviceLock().then(setBio);
      }),
    [],
  );

  useEffect(() => {
    if (until <= Date.now()) return;
    const timer = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(timer);
  }, [until]);

  if (!req) return null;
  const locked = until > now;

  const finish = (result: string | boolean) => {
    const r = req;
    setReq(null);
    r.resolve(result);
  };

  const submit = async () => {
    if (pin.length < PIN_MIN || busy) return;
    setError(null);
    if (req.mode === 'set') {
      if (first === null) {
        setFirst(pin);
        setPin('');
      } else if (first === pin) {
        finish(pin);
      } else {
        setFirst(null);
        setPin('');
        setError(t('pin.mismatch'));
      }
      return;
    }
    setBusy(true);
    const result = await checkPin(pin);
    setBusy(false);
    setPin('');
    if (result.ok) return finish(true);
    setUntil(result.lockedUntil);
    setNow(Date.now());
    setError(t('pin.wrong'));
  };

  const press = (digit: string) => {
    setError(null);
    setPin((p) => (p.length < PIN_MAX ? p + digit : p));
  };

  const useFingerprint = async () => {
    if (await deviceAuthenticate(req.prompt)) finish(true);
  };

  const keys = ['1', '2', '3', '4', '5', '6', '7', '8', '9'];
  const title = req.mode === 'set' ? (first === null ? t('pin.new') : t('pin.repeat')) : req.prompt;

  return (
    <Modal visible animationType="fade" onRequestClose={() => finish(false)} statusBarTranslucent>
      <View style={s.cover}>
        <BrandMark size={56} color={colors.primary} />
        <Title style={s.center}>{title}</Title>
        <View style={s.dots}>
          {Array.from({ length: Math.max(PIN_MIN, pin.length) }, (_, i) => (
            <View key={i} style={[s.dot, i < pin.length && { backgroundColor: colors.primary, borderColor: colors.primary }]} />
          ))}
        </View>
        {locked ? (
          <Dim style={s.center}>{t('pin.locked', { s: Math.ceil((until - now) / 1000) })}</Dim>
        ) : error ? (
          <Dim style={[s.center, { color: colors.danger }]}>{error}</Dim>
        ) : (
          <Dim style={s.center}>{req.mode === 'set' ? t('pin.length', { min: PIN_MIN, max: PIN_MAX }) : ' '}</Dim>
        )}
        <View style={s.pad}>
          {keys.map((k) => (
            <Key key={k} label={k} onPress={() => press(k)} disabled={locked} />
          ))}
          {req.mode === 'check' && bio ? <Key label="☝" onPress={useFingerprint} small /> : <View style={s.key} />}
          <Key label="0" onPress={() => press('0')} disabled={locked} />
          <Key label="⌫" onPress={() => setPin((p) => p.slice(0, -1))} small />
        </View>
        <Button label={t('pin.ok')} onPress={submit} disabled={locked || pin.length < PIN_MIN} loading={busy} style={s.wide} />
        <Button label={t('common.cancel')} variant="ghost" onPress={() => finish(false)} style={s.wide} />
      </View>
    </Modal>
  );
}

function Key({ label, onPress, disabled, small }: { label: string; onPress: () => void; disabled?: boolean; small?: boolean }) {
  const s = useStyles();
  return (
    <Pressable
      onPress={onPress}
      disabled={disabled}
      style={({ pressed }) => [s.key, s.keyBg, pressed && s.pressed, disabled && s.disabled]}
      accessibilityLabel={label}>
      <Txt style={[s.keyText, small && s.keySmall]}>{label}</Txt>
    </Pressable>
  );
}

const useStyles = makeStyles((c) =>
  StyleSheet.create({
    cover: { flex: 1, backgroundColor: c.bg, alignItems: 'center', justifyContent: 'center', gap: space.md, padding: space.lg },
    center: { textAlign: 'center' },
    dots: { flexDirection: 'row', gap: 14, minHeight: 18 },
    dot: { width: 16, height: 16, borderRadius: 8, borderWidth: 2, borderColor: c.textFaint },
    pad: { flexDirection: 'row', flexWrap: 'wrap', width: 3 * 84 + 2 * 16, gap: 16, justifyContent: 'center', marginTop: space.sm },
    key: { width: 84, height: 64, alignItems: 'center', justifyContent: 'center' },
    keyBg: { borderRadius: 32, backgroundColor: c.surface },
    pressed: { backgroundColor: c.raised },
    disabled: { opacity: 0.4 },
    keyText: { fontFamily: fonts.bold, fontSize: 28, color: c.text },
    keySmall: { fontSize: 24 },
    wide: { alignSelf: 'stretch' },
  }),
);
