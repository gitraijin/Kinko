import * as Clipboard from 'expo-clipboard';
import { router, useLocalSearchParams } from 'expo-router';
import { useState } from 'react';
import { Alert, StyleSheet, View } from 'react-native';

import { Badge, Button, Card, Dim, ErrorText, Header, Input, Label, Row, Screen, Txt } from '@/components/ui';
import { errorText, useLoad } from '@/lib/data';
import { shortKey } from '@/lib/format';
import { usePreferences } from '@/lib/preferences';
import { awaitScan } from '@/lib/scan';
import { signer, type Wallet } from '@signer';
import { fonts, makeStyles, space, useTheme } from '@/theme';

/**
 * Nostr Wallet Connect links to the user's own wallets. Kinko keeps only the
 * link (encrypted, native side); the first wallet pays for apps that ask.
 */
export default function Wallets() {
  const { t } = usePreferences();
  const s = useStyles();
  // add=<link>: opened from a nostr+walletconnect:// link.
  const { add } = useLocalSearchParams<{ add?: string }>();
  const { data: wallets, reload } = useLoad(() => signer().getWallets());
  const [uri, setUri] = useState(add ?? '');
  const [name, setName] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [open, setOpen] = useState<string | null>(null);

  // A new link while the screen is open (another app sent it): show it.
  const [seenAdd, setSeenAdd] = useState(add);
  if (add !== seenAdd) {
    setSeenAdd(add);
    if (add) setUri(add);
  }

  const save = async () => {
    setError(null);
    if (!signer().isNwcUri(uri)) {
      setError(t('wallets.invalid'));
      return;
    }
    setBusy(true);
    try {
      const w = await signer().addWallet(uri.trim(), name.trim());
      setUri('');
      setName('');
      if (add) router.setParams({ add: '' });
      await reload();
      setOpen(w.id);
    } catch (e) {
      setError(errorText(e));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Screen onRefresh={reload}>
      <Header title={t('wallets.title')} />
      <Dim>{t('wallets.intro')}</Dim>

      {wallets && wallets.length === 0 ? (
        <Card>
          <Txt style={s.bold}>{t('wallets.empty')}</Txt>
        </Card>
      ) : null}
      {(wallets ?? []).map((w, i) => (
        <WalletCard
          key={w.id}
          wallet={w}
          isDefault={i === 0}
          open={open === w.id}
          onToggle={() => setOpen(open === w.id ? null : w.id)}
          onChange={reload}
        />
      ))}

      <Card label={t('wallets.add')}>
        <Dim>{t('wallets.addText')}</Dim>
        <Label>{t('wallets.link')}</Label>
        <Input
          value={uri}
          onChangeText={setUri}
          placeholder="nostr+walletconnect://…"
          autoCapitalize="none"
          autoCorrect={false}
          secureTextEntry={uri.length > 0}
        />
        <View style={s.buttons}>
          <Button
            label={t('wallets.paste')}
            variant="secondary"
            style={s.half}
            onPress={async () => {
              const text = (await Clipboard.getStringAsync()).trim();
              if (signer().isNwcUri(text)) {
                setUri(text);
                setError(null);
              } else setError(t('wallets.noLink'));
            }}
          />
          <Button
            label={t('wallets.scan')}
            variant="secondary"
            style={s.half}
            onPress={() => {
              awaitScan((data) => {
                setUri(data.trim());
                setError(signer().isNwcUri(data) ? null : t('wallets.invalid'));
              });
              router.push('/scan');
            }}
          />
        </View>
        <Label>{t('wallets.name')}</Label>
        <Input value={name} onChangeText={setName} placeholder={t('wallets.namePlaceholder')} />
        <ErrorText>{error}</ErrorText>
        <Button label={t('wallets.add')} onPress={save} loading={busy} disabled={!uri.trim()} />
      </Card>
    </Screen>
  );
}

function WalletCard({
  wallet,
  isDefault,
  open,
  onToggle,
  onChange,
}: {
  wallet: Wallet;
  isDefault: boolean;
  open: boolean;
  onToggle: () => void;
  onChange: () => Promise<void>;
}) {
  const { t, lang } = usePreferences();
  const { colors } = useTheme();
  const s = useStyles();
  const [balance, setBalance] = useState<number | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const run = async (what: string, fn: () => Promise<void>) => {
    setBusy(what);
    setError(null);
    try {
      await fn();
    } catch (e) {
      setError(errorText(e));
    } finally {
      setBusy(null);
    }
  };

  const remove = () =>
    Alert.alert(t('wallets.remove'), t('wallets.removeConfirm', { name: wallet.name }), [
      { text: t('common.cancel'), style: 'cancel' },
      {
        text: t('wallets.remove'),
        style: 'destructive',
        onPress: () => run('remove', async () => {
          await signer().deleteWallet(wallet.id);
          await onChange();
        }),
      },
    ]);

  return (
    <Card>
      <Row
        title={wallet.name}
        subtitle={wallet.lud16 && wallet.lud16 !== wallet.name ? wallet.lud16 : shortKey(wallet.pubkey, 8, 6)}
        right={isDefault ? <Badge label={t('wallets.default')} color={colors.success} /> : undefined}
        onPress={onToggle}
      />
      {!wallet.canPay ? <ErrorText>{t('wallets.noPay')}</ErrorText> : null}
      {wallet.methods.length === 0 ? <Dim>{t('wallets.unreachable')}</Dim> : null}
      {open ? (
        <View style={s.details}>
          <Row title={t('wallets.relays')} subtitle={wallet.relays.map((r) => r.replace(/^wss?:\/\//, '')).join(', ')} />
          <Row title={t('wallets.encryption')} subtitle={wallet.nip44 ? 'NIP-44' : 'NIP-04'} />
          {wallet.methods.includes('get_balance') ? (
            <Row
              title={t('wallets.balance')}
              subtitle={balance === null ? undefined : t('wallets.sats', { n: balance.toLocaleString(lang) })}
              right={
                <Button
                  label={t('wallets.balanceLoad')}
                  variant="ghost"
                  loading={busy === 'balance'}
                  onPress={() => run('balance', async () => setBalance(await signer().getWalletBalance(wallet.id)))}
                />
              }
            />
          ) : null}
          <ErrorText>{error}</ErrorText>
          {!isDefault ? (
            <Button
              label={t('wallets.makeDefault')}
              variant="secondary"
              loading={busy === 'default'}
              onPress={() => run('default', async () => {
                await signer().makeDefaultWallet(wallet.id);
                await onChange();
              })}
            />
          ) : null}
          <Button
            label={t('wallets.check')}
            variant="secondary"
            loading={busy === 'check'}
            onPress={() => run('check', async () => {
              await signer().refreshWallet(wallet.id);
              await onChange();
            })}
          />
          <Button label={t('wallets.remove')} variant="danger" loading={busy === 'remove'} onPress={remove} />
        </View>
      ) : null}
    </Card>
  );
}

const useStyles = makeStyles(() =>
  StyleSheet.create({
    bold: { fontFamily: fonts.bold, fontSize: 17 },
    buttons: { flexDirection: 'row', gap: space.sm },
    half: { flex: 1 },
    details: { gap: space.sm },
  }),
);
