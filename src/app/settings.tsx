import Constants from 'expo-constants';
import { Pressable, StyleSheet, View } from 'react-native';

import { Card, Chips, Dim, Header, Label, Screen, ToggleRow } from '@/components/ui';
import { LANGUAGE_NAMES, LANGUAGES, type LanguageSetting } from '@/i18n';
import { authenticate, canAuthenticate } from '@/lib/auth';
import { kindName } from '@/lib/format';
import { usePreferences } from '@/lib/preferences';
import { signer } from '@signer';
import { ACCENT_COLORS, makeStyles, space, type ThemeName, THEME_ORDER, themes, useTheme } from '@/theme';
import { useState } from 'react';

export default function Settings() {
  const prefs = usePreferences();
  const { t } = prefs;
  const { settings, updateSettings, colors } = useTheme();
  const s = useStyles();
  const [lockError, setLockError] = useState(false);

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

      <Card label={t('settings.about')}>
        <Dim>{t('settings.aboutText')}</Dim>
        <Dim>{t('settings.version', { v: Constants.expoConfig?.version ?? '?' })}</Dim>
      </Card>
    </Screen>
  );
}

const useStyles = makeStyles((c) =>
  StyleSheet.create({
    sub: { marginTop: space.sm },
    swatches: { flexDirection: 'row', flexWrap: 'wrap', gap: 10 },
    swatch: { width: 36, height: 36, borderRadius: 18, borderWidth: 3, borderColor: 'transparent' },
    swatchDefault: { backgroundColor: c.raised, overflow: 'hidden' },
    swatchHalf: { position: 'absolute', left: 0, top: 0, bottom: 0, width: '50%' },
  }),
);
