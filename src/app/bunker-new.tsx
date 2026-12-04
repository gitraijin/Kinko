import * as Clipboard from 'expo-clipboard';
import { router, useLocalSearchParams } from 'expo-router';
import { useState } from 'react';
import { ActivityIndicator, StyleSheet, View } from 'react-native';

import { QrCode } from '@/components/QrCode';
import { Button, Card, Chips, Dim, ErrorText, Header, Input, Label, Screen, Segmented, Title, Txt } from '@/components/ui';
import { useBunker } from '@/lib/bunker';
import { errorText, useLoad } from '@/lib/data';
import { ensureNotifications } from '@/lib/permissions';
import { useT } from '@/lib/preferences';
import { type Policy, signer } from '@signer';
import { fonts, makeStyles, space, useTheme } from '@/theme';

export default function BunkerNew() {
  const params = useLocalSearchParams<{ secret?: string }>();
  const t = useT();
  const s = useStyles();
  const { colors } = useTheme();
  const { data: accounts } = useLoad(() => signer().getAccounts());
  const { bunker } = useBunker();
  const [name, setName] = useState('');
  const [account, setAccount] = useState<string | null>(null);
  const [policy, setPolicy] = useState<Policy>('basic');
  const [created, setCreated] = useState<{ uri: string; secret: string; name: string } | null>(null);
  const [copied, setCopied] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // An open link from the bunker screen.
  const existing = params.secret ? bunker?.invites.find((i) => i.secret === params.secret) : undefined;
  const shown = created ?? (existing ? { uri: existing.uri, secret: existing.secret, name: existing.name } : null);
  const stillOpen = shown && bunker ? bunker.invites.some((i) => i.secret === shown.secret) : true;

  if (!accounts) return null;
  const chosen = account ?? accounts[0]?.pubkey;

  const create = async () => {
    if (!chosen) return;
    setBusy(true);
    setError(null);
    try {
      await ensureNotifications();
      const label = name.trim() || 'Bunker';
      const uri = await signer().createBunker(chosen, label, policy);
      setCreated({ uri, secret: /secret=([0-9a-f]+)/.exec(uri)?.[1] ?? '', name: label });
    } catch (e) {
      setError(errorText(e));
    } finally {
      setBusy(false);
    }
  };

  if (shown) {
    if (!stillOpen) {
      return (
        <Screen footer={<Button label={t('bunker.done')} onPress={() => router.dismissTo('/')} />}>
          <Header title={t('bunker.connected')} />
          <Card>
            <Title style={{ color: colors.success }}>✓ {t('bunker.connected')}</Title>
            <Txt>{t('bunker.connectedText', { app: shown.name })}</Txt>
          </Card>
        </Screen>
      );
    }
    return (
      <Screen>
        <Header title={t('bunker.linkTitle')} />
        <Card>
          <View style={s.qr}>
            <QrCode value={shown.uri} size={260} />
          </View>
          <Txt style={s.uri} selectable>
            {shown.uri}
          </Txt>
          <Button
            label={copied ? t('common.copied') : t('common.copy')}
            variant="secondary"
            onPress={async () => {
              await Clipboard.setStringAsync(shown.uri);
              setCopied(true);
              setTimeout(() => setCopied(false), 1500);
            }}
          />
          <Dim>{t('bunker.linkHint')}</Dim>
        </Card>
        <Card>
          <View style={s.waiting}>
            <ActivityIndicator color={colors.primary} />
            <Txt style={s.flex}>{t('bunker.waiting')}</Txt>
          </View>
        </Card>
      </Screen>
    );
  }

  return (
    <Screen footer={<Button label={t('bunker.create')} onPress={create} loading={busy} disabled={!chosen} />}>
      <Header title={t('bunker.new')} />
      <Dim>{t('bunker.newText')}</Dim>
      <Card>
        <Label>{t('bunker.name')}</Label>
        <Input value={name} onChangeText={setName} placeholder={t('bunker.namePlaceholder')} autoCapitalize="words" />
      </Card>
      {accounts.length > 1 ? (
        <Card label={t('sign.account')}>
          <Chips options={accounts.map((a) => ({ value: a.pubkey, label: a.name }))} value={chosen ?? ''} onChange={setAccount} />
        </Card>
      ) : null}
      <Card label={t('app.policy')}>
        <Segmented<Policy>
          options={[
            { value: 'basic', label: t('policy.basic') },
            { value: 'manual', label: t('policy.manual') },
          ]}
          value={policy}
          onChange={setPolicy}
        />
        <Dim>{policy === 'basic' ? t('policy.basicText') : t('policy.manualText')}</Dim>
      </Card>
      <ErrorText>{error}</ErrorText>
    </Screen>
  );
}

const useStyles = makeStyles(() =>
  StyleSheet.create({
    qr: { alignItems: 'center', paddingVertical: space.sm },
    uri: { fontFamily: fonts.medium, fontSize: 13, lineHeight: 19 },
    waiting: { flexDirection: 'row', alignItems: 'center', gap: space.md },
    flex: { flex: 1 },
  }),
);
