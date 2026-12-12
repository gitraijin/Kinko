import * as Clipboard from 'expo-clipboard';
import { router, useLocalSearchParams } from 'expo-router';
import { usePreventScreenCapture } from 'expo-screen-capture';
import { useState } from 'react';
import { Alert, Pressable, StyleSheet, View } from 'react-native';

import { Avatar } from '@/components/Avatar';
import { QrCode } from '@/components/QrCode';
import { Badge, Button, Card, Dim, Header, Input, Label, Screen, Txt } from '@/components/ui';
import { authenticate, canAuthenticate } from '@/lib/auth';
import { useLoad } from '@/lib/data';
import { useT } from '@/lib/preferences';
import { useProfiles } from '@/lib/profiles';
import { signer } from '@signer';
import { fonts, makeStyles, space, useTheme } from '@/theme';

export default function AccountScreen() {
  const { pubkey, fresh } = useLocalSearchParams<{ pubkey: string; fresh?: string }>();
  const t = useT();
  const s = useStyles();
  const { colors } = useTheme();
  const { data, reload } = useLoad(async () => {
    const [accounts, apps] = await Promise.all([signer().getAccounts(), signer().getApps()]);
    return { accounts, apps: apps.filter((a) => a.pubkey === pubkey) };
  }, pubkey);
  const [edited, setName] = useState<string | null>(null);
  const [nsec, setNsec] = useState<string | null>(null);
  const [words, setWords] = useState<string | null>(null);
  const [copied, setCopied] = useState<'npub' | 'nsec' | 'ncrypt' | null>(null);
  const [password, setPassword] = useState('');
  const [password2, setPassword2] = useState('');
  const [ncrypt, setNcrypt] = useState<string | null>(null);
  const [encrypting, setEncrypting] = useState(false);
  const profiles = useProfiles(pubkey ? [pubkey] : []);

  const index = data?.accounts.findIndex((a) => a.pubkey === pubkey) ?? -1;
  const account = index >= 0 ? data!.accounts[index] : undefined;

  if (!data) return null;
  if (!account) return null;

  const name = edited ?? account.name;

  const encrypt = async () => {
    if ((await canAuthenticate()) && !(await authenticate(t('ncrypt.title')))) return;
    setEncrypting(true);
    try {
      setNcrypt(await signer().exportNcryptsec(account.pubkey, password));
      setPassword('');
      setPassword2('');
    } finally {
      setEncrypting(false);
    }
  };

  const copy = async (what: 'npub' | 'nsec' | 'ncrypt', value: string) => {
    await Clipboard.setStringAsync(value);
    setCopied(what);
    setTimeout(() => setCopied(null), 1500);
  };

  const reveal = async () => {
    if (nsec) {
      setNsec(null);
      return;
    }
    if ((await canAuthenticate()) && !(await authenticate(t('account.reveal')))) return;
    setNsec(await signer().exportNsec(account.pubkey));
  };

  const revealWords = async () => {
    if (words) {
      setWords(null);
      return;
    }
    if ((await canAuthenticate()) && !(await authenticate(t('account.showWords')))) return;
    setWords(await signer().exportMnemonic(account.pubkey));
  };

  const remove = () =>
    Alert.alert(t('account.delete'), t('account.deleteConfirm', { name: account.name }), [
      { text: t('common.cancel'), style: 'cancel' },
      {
        text: t('common.delete'),
        style: 'destructive',
        onPress: async () => {
          if ((await canAuthenticate()) && !(await authenticate(t('account.delete')))) return;
          await signer().deleteAccount(account.pubkey);
          router.dismissTo('/');
        },
      },
    ]);

  return (
    <Screen>
      <Header title={account.name} right={index === 0 ? <Badge label={t('accounts.default')} /> : undefined} />
      {fresh ? (
        <Card style={{ backgroundColor: colors.primary + '22' }}>
          <Txt style={s.strong}>{t('account.newKey')}</Txt>
        </Card>
      ) : null}

      {profiles[account.pubkey] ? (
        <Card>
          <View style={s.profile}>
            <Avatar name={account.name} profile={profiles[account.pubkey]} size={64} />
            <View style={s.flex}>
              <Txt style={s.strong} numberOfLines={1}>{profiles[account.pubkey].name ?? account.name}</Txt>
              {profiles[account.pubkey].nip05 ? <Dim numberOfLines={1}>{profiles[account.pubkey].nip05}</Dim> : null}
            </View>
          </View>
        </Card>
      ) : null}

      <Card>
        <View style={s.qr}>
          <QrCode value={account.npub} size={232} />
        </View>
        <Label>{t('account.npub')}</Label>
        <Pressable onPress={() => copy('npub', account.npub)}>
          <Txt style={s.key} selectable>{account.npub}</Txt>
        </Pressable>
        <Button label={copied === 'npub' ? t('common.copied') : t('common.copy')} variant="ghost" onPress={() => copy('npub', account.npub)} />
      </Card>

      {account.hasMnemonic ? (
        <Card label={t('account.words')}>
          <Dim>{t('account.wordsText')}</Dim>
          {words ? <Words value={words} /> : null}
          <Button label={words ? t('account.hide') : t('account.showWords')} variant={fresh && !words ? 'primary' : 'secondary'} onPress={revealWords} />
        </Card>
      ) : null}

      <Card label={t('account.backup')}>
        <Dim>{t('account.backupText')}</Dim>
        {nsec ? <Secret value={nsec} /> : null}
        <Button label={nsec ? t('account.hide') : t('account.reveal')} variant="secondary" onPress={reveal} />
        {nsec ? <Button label={copied === 'nsec' ? t('common.copied') : t('common.copy')} variant="ghost" onPress={() => copy('nsec', nsec)} /> : null}
      </Card>

      <Card label={t('ncrypt.title')}>
        <Dim>{t('ncrypt.text')}</Dim>
        {ncrypt ? (
          <>
            <Txt style={s.key} selectable>{ncrypt}</Txt>
            <Button label={copied === 'ncrypt' ? t('common.copied') : t('common.copy')} variant="secondary" onPress={() => copy('ncrypt', ncrypt)} />
            <Button label={t('account.hide')} variant="ghost" onPress={() => setNcrypt(null)} />
          </>
        ) : (
          <>
            <Input value={password} onChangeText={setPassword} placeholder={t('ncrypt.password')} secureTextEntry importantForAutofill="no" />
            <Input value={password2} onChangeText={setPassword2} placeholder={t('ncrypt.repeat')} secureTextEntry importantForAutofill="no" />
            {password2 && password !== password2 ? <Dim style={{ color: colors.warning }}>{t('ncrypt.mismatch')}</Dim> : null}
            {password && password.length < 8 ? <Dim>{t('ncrypt.short')}</Dim> : null}
            <Button
              label={encrypting ? t('ncrypt.working') : t('ncrypt.button')}
              variant="secondary"
              loading={encrypting}
              disabled={password.length < 8 || password !== password2}
              onPress={encrypt}
            />
          </>
        )}
      </Card>

      <Card label={t('account.name')}>
        <Input value={name} onChangeText={setName} autoCapitalize="words" />
        <Button
          label={t('common.save')}
          variant="secondary"
          disabled={!name.trim() || name.trim() === account.name}
          onPress={async () => {
            await signer().renameAccount(account.pubkey, name.trim());
            setName(null);
            reload();
          }}
        />
        {index > 0 ? (
          <Button
            label={t('account.makeDefault')}
            variant="ghost"
            onPress={async () => {
              await signer().makeDefaultAccount(account.pubkey);
              reload();
            }}
          />
        ) : null}
        <Dim>{t('account.apps', { n: data.apps.length })}</Dim>
      </Card>

      <Button label={t('account.delete')} variant="danger" onPress={remove} />
    </Screen>
  );
}

/** The nsec on screen: screenshots and screen recording are blocked meanwhile. */
function Secret({ value }: { value: string }) {
  usePreventScreenCapture();
  const s = useStyles();
  return (
    <Txt style={[s.key, s.secret]} selectable>
      {value}
    </Txt>
  );
}

/** The recovery words, numbered in two columns; no copy button (they belong on paper). */
function Words({ value }: { value: string }) {
  usePreventScreenCapture();
  const s = useStyles();
  const list = value.split(' ');
  const half = Math.ceil(list.length / 2);
  return (
    <View style={[s.secret, s.words]}>
      {[list.slice(0, half), list.slice(half)].map((column, c) => (
        <View key={c} style={s.flex}>
          {column.map((word, i) => (
            <Txt key={i} style={s.word}>
              <Txt style={s.wordNo}>{String(c * half + i + 1).padStart(2, ' ')}  </Txt>
              {word}
            </Txt>
          ))}
        </View>
      ))}
    </View>
  );
}

const useStyles = makeStyles((c) =>
  StyleSheet.create({
    qr: { alignItems: 'center', paddingVertical: space.sm },
    key: { fontFamily: fonts.medium, fontSize: 15, lineHeight: 22, color: c.text },
    secret: { backgroundColor: c.raised, borderRadius: 16, padding: space.md, color: c.warning },
    strong: { fontFamily: fonts.bold, fontSize: 17 },
    profile: { flexDirection: 'row', alignItems: 'center', gap: space.md },
    flex: { flex: 1 },
    words: { flexDirection: 'row', gap: space.md },
    word: { fontFamily: fonts.medium, fontSize: 16, lineHeight: 28, color: c.warning },
    wordNo: { fontFamily: fonts.medium, fontSize: 13, color: c.textFaint },
  }),
);
