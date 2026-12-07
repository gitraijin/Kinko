import { router } from 'expo-router';
import { useState } from 'react';
import { StyleSheet, View } from 'react-native';

import { BrandMark } from '@/components/BrandMark';
import { Button, Dim, ErrorText, Screen, Title, Txt } from '@/components/ui';
import { errorText } from '@/lib/data';
import { useT } from '@/lib/preferences';
import { signer } from '@signer';
import { fonts, makeStyles, space, useTheme } from '@/theme';

export default function Welcome() {
  const t = useT();
  const s = useStyles();
  const { colors } = useTheme();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const create = async () => {
    setBusy(true);
    setError(null);
    try {
      const account = await signer().createAccount(t('welcome.defaultName'));
      router.replace({ pathname: '/account/[pubkey]', params: { pubkey: account.pubkey, fresh: '1' } });
    } catch (e) {
      setError(errorText(e));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Screen
      scroll={false}
      footer={
        <>
          <ErrorText>{error}</ErrorText>
          <Button label={t('welcome.create')} onPress={create} loading={busy} />
          <Button label={t('welcome.import')} variant="secondary" onPress={() => router.push('/import')} />
          <Button label={t('backup.restore')} variant="ghost" onPress={() => router.push('/restore')} />
        </>
      }>
      <View style={s.hero}>
        <BrandMark size={132} color={colors.primary} />
        <Title style={s.name}>Kinko</Title>
        <Txt style={s.tagline}>{t('welcome.tagline')}</Txt>
        <Dim style={s.text}>{t('welcome.text')}</Dim>
      </View>
    </Screen>
  );
}

const useStyles = makeStyles(() =>
  StyleSheet.create({
    hero: { flex: 1, alignItems: 'center', justifyContent: 'center', gap: space.md, paddingHorizontal: space.md },
    name: { fontSize: 40, lineHeight: 48 },
    tagline: { fontFamily: fonts.bold, fontSize: 19, textAlign: 'center' },
    text: { textAlign: 'center', fontSize: 15, lineHeight: 22 },
  }),
);
