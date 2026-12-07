import Constants from 'expo-constants';
import { router } from 'expo-router';
import * as Sharing from 'expo-sharing';
import { Linking, Pressable, StyleSheet, View } from 'react-native';

import { Button, Card, Chips, Dim, ErrorText, Header, Input, Label, Screen, ToggleRow, Txt } from '@/components/ui';
import { LANGUAGE_NAMES, LANGUAGES, type LanguageSetting } from '@/i18n';
import { authenticate, canAuthenticate } from '@/lib/auth';
import { kindName } from '@/lib/format';
import { chooseNewPin, clearPin, hasPin, setPin } from '@/lib/pin';
import { usePreferences } from '@/lib/preferences';
import { signer } from '@signer';
import { ACCENT_COLORS, makeStyles, space, type ThemeName, THEME_ORDER, themes, useTheme } from '@/theme';
import { useEffect, useState } from 'react';

const FEEDBACK_URL = 'https://github.com/gitraijin/Kinko/issues';
const VERSION_URL = 'https://raijinhub.com/kinko/version.json';

/** -1, 0 or 1 for dotted versions like 0.3.10. */
function compareVersions(a: string, b: string): number {
  const pa = a.split('.').map((n) => parseInt(n, 10) || 0);
  const pb = b.split('.').map((n) => parseInt(n, 10) || 0);
  for (let i = 0; i < Math.max(pa.length, pb.length); i++) {
    const d = (pa[i] ?? 0) - (pb[i] ?? 0);
    if (d) return d > 0 ? 1 : -1;
  }
  return 0;
}

export default function Settings() {
  const prefs = usePreferences();
  const { t } = prefs;
  const { settings, updateSettings, colors } = useTheme();
  const s = useStyles();
  const [lockError, setLockError] = useState(false);
  const [pinSet, setPinSet] = useState(false);
  const [tor, setTor] = useState(() => signer().getTor());
  const orbot = signer().isOrbotInstalled();
  const [whitelist, setWhitelist] = useState<string[]>(() => signer().getAuthWhitelist());
  const [relay, setRelay] = useState('');
  const [backupNote, setBackupNote] = useState<string | null>(null);
  const [backupError, setBackupError] = useState<string | null>(null);
  const [backupBusy, setBackupBusy] = useState(false);
  const [withKeys, setWithKeys] = useState(false);
  const [backupPassword, setBackupPassword] = useState('');
  const [backupPassword2, setBackupPassword2] = useState('');
  const [update, setUpdate] = useState<{ state: 'checking' | 'current' | 'new' | 'error'; version?: string; page?: string; zapstore?: string } | null>(null);
  const version = Constants.expoConfig?.version ?? '0';

  useEffect(() => {
    hasPin().then(setPinSet);
  }, []);

  const newPin = async () => {
    // Changing it needs the current PIN (or the screen lock).
    if ((await canAuthenticate()) && !(await authenticate(t('lock.prompt')))) return;
    const pin = await chooseNewPin(t('pin.new'));
    if (!pin) return;
    await setPin(pin);
    setPinSet(true);
  };

  const removePin = async () => {
    if (!(await authenticate(t('lock.prompt')))) return;
    await clearPin();
    setPinSet(false);
    // Without a PIN and without a screen lock the locks cannot work.
    if (!(await canAuthenticate())) prefs.update({ lockApp: false, lockApprovals: false });
  };

  const toggleTor = async (on: boolean) => {
    await signer().setTor(on);
    setTor(on);
    // Profile pictures are loaded by the app itself, not through Tor.
    if (on) prefs.update({ loadProfiles: false });
  };

  const addRelay = async () => {
    if (!signer().relayHost(relay)) return;
    setWhitelist(await signer().setAuthWhitelist([...whitelist, relay]));
    setRelay('');
  };

  const backupReady = !withKeys || (backupPassword.length >= 8 && backupPassword === backupPassword2);

  /** The password for the keys, or null for apps only; false when the lock was not passed. */
  const backupKeyPassword = async (): Promise<string | null | false> => {
    if (!withKeys) return null;
    if ((await canAuthenticate()) && !(await authenticate(t('backup.withKeys')))) return false;
    return backupPassword;
  };

  const saveBackup = async () => {
    setBackupError(null);
    setBackupNote(null);
    const password = await backupKeyPassword();
    if (password === false) return;
    setBackupBusy(true);
    try {
      if (await signer().saveAppBackup(password)) setBackupNote(t('backup.saved'));
    } catch (e) {
      setBackupError(String((e as Error).message ?? e));
    } finally {
      setBackupBusy(false);
    }
  };

  const shareBackup = async () => {
    setBackupError(null);
    setBackupNote(null);
    const password = await backupKeyPassword();
    if (password === false) return;
    setBackupBusy(true);
    try {
      const uri = await signer().writeAppBackup(password);
      await Sharing.shareAsync(uri, { mimeType: 'application/json', dialogTitle: t('backup.share') });
    } catch (e) {
      setBackupError(String((e as Error).message ?? e));
    } finally {
      setBackupBusy(false);
    }
  };

  const checkUpdate = async () => {
    setUpdate({ state: 'checking' });
    try {
      const res = await fetch(VERSION_URL, { cache: 'no-store' });
      const info = (await res.json()) as { version: string; page?: string; zapstore?: string };
      setUpdate({ state: compareVersions(info.version, version) > 0 ? 'new' : 'current', version: info.version, page: info.page, zapstore: info.zapstore });
    } catch {
      setUpdate({ state: 'error' });
    }
  };

  const setLock = async (key: 'lockApp' | 'lockApprovals', value: boolean) => {
    setLockError(false);
    if (value && !(await canAuthenticate())) {
      setLockError(true);
      return;
    }
    // Turning a lock on or off needs the lock itself.
    if (!(await authenticate(t('lock.prompt')))) return;
    prefs.update({ [key]: value });
  };

  const system = settings.mode === 'system';
  const themeOptions = THEME_ORDER.map((name) => ({ value: name, label: themes[name].label }));

  return (
    <Screen>
      <Header title={t('settings.title')} />

      <Card label={t('settings.theme')}>
        <Chips<ThemeName>
          options={system ? themeOptions.filter((o) => themes[o.value].dark) : themeOptions}
          value={system ? settings.dark : settings.name}
          onChange={(name) => updateSettings(system ? { dark: name } : { name })}
        />
        <ToggleRow title={t('settings.followSystem')} value={system} onChange={(v) => updateSettings({ mode: v ? 'system' : 'manual' })} />
        {system ? (
          <Chips<ThemeName>
            options={themeOptions.filter((o) => !themes[o.value].dark)}
            value={settings.light}
            onChange={(light) => updateSettings({ light })}
          />
        ) : null}
        <Label style={s.sub}>{t('settings.accent')}</Label>
        <View style={s.swatches}>
          <Pressable
            onPress={() => updateSettings({ accent: null })}
            style={[s.swatch, s.swatchDefault, settings.accent === null && { borderColor: colors.text }]}
            accessibilityLabel={t('settings.accentDefault')}>
            <View style={[s.swatchHalf, { backgroundColor: themes[settings.name].colors.primary }]} />
          </Pressable>
          {ACCENT_COLORS.map((c) => (
            <Pressable
              key={c}
              onPress={() => updateSettings({ accent: c })}
              style={[s.swatch, { backgroundColor: c }, settings.accent === c && { borderColor: colors.text }]}
              accessibilityLabel={c}
            />
          ))}
        </View>
      </Card>

      <Card label={t('settings.language')}>
        <Chips<LanguageSetting>
          options={[
            { value: 'system', label: t('settings.languageSystem') },
            ...LANGUAGES.map((l) => ({ value: l, label: LANGUAGE_NAMES[l] })),
          ]}
          value={prefs.language}
          onChange={(language) => prefs.update({ language })}
        />
      </Card>

      <Card label={t('settings.security')}>
        <ToggleRow title={t('settings.lockApp')} subtitle={t('settings.lockAppText')} value={prefs.lockApp} onChange={(v) => setLock('lockApp', v)} />
        <ToggleRow
          title={t('settings.lockApprovals')}
          subtitle={t('settings.lockApprovalsText')}
          value={prefs.lockApprovals}
          onChange={(v) => setLock('lockApprovals', v)}
        />
        {lockError ? <Dim style={{ color: colors.warning }}>{t('settings.noLock')}</Dim> : null}
        <Label style={s.sub}>{t('pin.title')}</Label>
        <Dim>{pinSet ? t('pin.onText') : t('pin.offText')}</Dim>
        <View style={s.row}>
          <Button label={pinSet ? t('pin.change') : t('pin.set')} variant="secondary" onPress={newPin} style={s.flex} />
          {pinSet ? <Button label={t('pin.remove')} variant="ghost" onPress={removePin} style={s.flex} /> : null}
        </View>
      </Card>

      <Card label={t('settings.network')}>
        <ToggleRow title={t('tor.title')} subtitle={t('tor.text')} value={tor} onChange={toggleTor} />
        {tor && !orbot ? <Dim style={{ color: colors.warning }}>{t('tor.missing')}</Dim> : null}
        {tor ? <Button label={orbot ? t('tor.open') : t('tor.install')} variant="ghost" onPress={() => signer().openOrbot()} /> : null}
        <Label style={s.sub}>{t('authlist.title')}</Label>
        <Dim>{t('authlist.text')}</Dim>
        {whitelist.map((host) => (
          <View key={host} style={s.listRow}>
            <Txt style={s.flex} numberOfLines={1}>{host}</Txt>
            <Pressable onPress={async () => setWhitelist(await signer().setAuthWhitelist(whitelist.filter((h) => h !== host)))} hitSlop={10} accessibilityLabel={t('common.delete')}>
              <Txt style={{ color: colors.danger }}>✕</Txt>
            </Pressable>
          </View>
        ))}
        <View style={s.row}>
          <Input value={relay} onChangeText={setRelay} placeholder="relay.example.com" style={s.flex} onSubmitEditing={addRelay} />
          <Button label={t('authlist.add')} variant="secondary" onPress={addRelay} disabled={!signer().relayHost(relay)} />
        </View>
      </Card>

      <Card label={t('backup.title')}>
        <Dim>{t('backup.text')}</Dim>
        <ToggleRow title={t('backup.withKeys')} subtitle={t('backup.withKeysHint')} value={withKeys} onChange={setWithKeys} />
        {withKeys ? (
          <>
            <Input value={backupPassword} onChangeText={setBackupPassword} placeholder={t('ncrypt.password')} secureTextEntry importantForAutofill="no" />
            <Input value={backupPassword2} onChangeText={setBackupPassword2} placeholder={t('ncrypt.repeat')} secureTextEntry importantForAutofill="no" />
            {backupPassword2 && backupPassword !== backupPassword2 ? <Dim style={{ color: colors.warning }}>{t('ncrypt.mismatch')}</Dim> : null}
            {backupPassword && backupPassword.length < 8 ? <Dim>{t('ncrypt.short')}</Dim> : null}
          </>
        ) : null}
        <View style={s.row}>
          <Button label={t('backup.save')} variant="secondary" onPress={saveBackup} disabled={!backupReady} loading={backupBusy} style={s.flex} />
          <Button label={t('backup.share')} variant="secondary" onPress={shareBackup} disabled={!backupReady || backupBusy} style={s.flex} />
        </View>
        <Button label={t('backup.restore')} variant="secondary" onPress={() => router.push('/restore')} />
        {backupNote ? <Dim style={{ color: colors.success }}>{backupNote}</Dim> : null}
        {backupError ? <ErrorText>{backupError}</ErrorText> : null}
      </Card>

      <Card label={t('settings.privacy')}>
        <ToggleRow
          title={t('settings.loadProfiles')}
          subtitle={t('settings.loadProfilesText')}
          value={prefs.loadProfiles}
          onChange={(loadProfiles) => prefs.update({ loadProfiles })}
        />
      </Card>

      <Card label={t('settings.basicKinds')}>
        <Dim>{signer().basicKinds().map((k) => `${kindName(t, k)} (${k})`).join(' · ')}</Dim>
      </Card>

      <Card label={t('settings.help')}>
        <Button label={t('help.feedback')} variant="secondary" onPress={() => Linking.openURL(FEEDBACK_URL)} />
        <Button label={t('help.update')} variant="secondary" onPress={checkUpdate} loading={update?.state === 'checking'} />
        {update?.state === 'current' ? <Dim>{t('help.current', { v: version })}</Dim> : null}
        {update?.state === 'error' ? <ErrorText>{t('help.updateError')}</ErrorText> : null}
        {update?.state === 'new' ? (
          <>
            <Txt>{t('help.newVersion', { v: update.version ?? '' })}</Txt>
            <View style={s.row}>
              {update.zapstore ? <Button label="Zapstore" onPress={() => Linking.openURL(update.zapstore!)} style={s.flex} /> : null}
              {update.page ? <Button label={t('help.website')} variant="secondary" onPress={() => Linking.openURL(update.page!)} style={s.flex} /> : null}
            </View>
          </>
        ) : null}
      </Card>

      <Card label={t('settings.about')}>
        <Dim>{t('settings.aboutText')}</Dim>
        <Dim>{t('settings.version', { v: version })}</Dim>
      </Card>
    </Screen>
  );
}

const useStyles = makeStyles((c) =>
  StyleSheet.create({
    sub: { marginTop: space.sm },
    row: { flexDirection: 'row', gap: space.sm, alignItems: 'center' },
    flex: { flex: 1 },
    listRow: { flexDirection: 'row', alignItems: 'center', gap: space.sm, paddingVertical: 6 },
    swatches: { flexDirection: 'row', flexWrap: 'wrap', gap: 10 },
    swatch: { width: 36, height: 36, borderRadius: 18, borderWidth: 3, borderColor: 'transparent' },
    swatchDefault: { backgroundColor: c.raised, overflow: 'hidden' },
    swatchHalf: { position: 'absolute', left: 0, top: 0, bottom: 0, width: '50%' },
  }),
);
