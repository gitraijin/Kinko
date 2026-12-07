import * as DocumentPicker from 'expo-document-picker';
import { router } from 'expo-router';
import { useState } from 'react';

import { Button, Card, Dim, ErrorText, Header, Input, Label, Screen, Txt } from '@/components/ui';
import { errorText } from '@/lib/data';
import { useT } from '@/lib/preferences';
import { signer } from '@signer';
import { useTheme } from '@/theme';

type Info = { keys: number; newKeys: number; apps: number };

/** Restores a Kinko backup file: keys (with their password) and apps. Reachable before any key exists. */
export default function Restore() {
  const t = useT();
  const { colors } = useTheme();
  const [file, setFile] = useState<{ uri: string; name: string } | null>(null);
  const [info, setInfo] = useState<Info | null>(null);
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState<{ keys: number; apps: number } | null>(null);
  const [noAccounts, setNoAccounts] = useState(false);

  const pick = async () => {
    setError(null);
    setDone(null);
    const picked = await DocumentPicker.getDocumentAsync({ type: ['application/json', 'text/plain', '*/*'], copyToCacheDirectory: true });
    if (picked.canceled || !picked.assets?.[0]) return;
    const asset = picked.assets[0];
    try {
      const found = await signer().inspectBackup(asset.uri);
      setFile({ uri: asset.uri, name: asset.name });
      setInfo(found);
      setNoAccounts((await signer().getAccounts()).length === 0);
    } catch {
      setFile(null);
      setInfo(null);
      setError(t('backup.invalid'));
    }
  };

  const restore = async () => {
    if (!file || !info) return;
    setBusy(true);
    setError(null);
    try {
      setDone(await signer().restoreAppBackup(file.uri, info.keys > 0 ? password : null));
      setPassword('');
    } catch (e) {
      const code = (e as { code?: string }).code;
      setError(code === 'ERR_PASSWORD' ? t('backup.wrongPassword') : code === 'ERR_BACKUP' ? t('backup.invalid') : errorText(e));
    } finally {
      setBusy(false);
    }
  };

  const footer = done ? (
    <Button label={t('backup.finish')} onPress={() => router.replace('/')} />
  ) : (
    <Button
      label={t('backup.restore')}
      onPress={restore}
      loading={busy}
      disabled={!info || (info.keys > 0 && !password) || (info.keys === 0 && noAccounts)}
    />
  );

  return (
    <Screen footer={footer}>
      <Header title={t('backup.restore')} />
      <Card>
        <Dim>{t('backup.restoreText')}</Dim>
        <Button label={t('backup.pick')} variant="secondary" onPress={pick} disabled={busy} />
        {file && info ? (
          <>
            <Txt>{file.name}</Txt>
            <Dim>{t('backup.contains', { keys: info.keys, newKeys: info.newKeys, apps: info.apps })}</Dim>
            {info.keys > 0 && !done ? (
              <>
                <Label>{t('ncrypt.password')}</Label>
                <Input value={password} onChangeText={setPassword} secureTextEntry importantForAutofill="no" onSubmitEditing={restore} />
              </>
            ) : null}
            {info.keys === 0 && noAccounts ? <Dim style={{ color: colors.warning }}>{t('backup.noKeys')}</Dim> : null}
          </>
        ) : null}
        {done ? <Dim style={{ color: colors.success }}>{t('backup.done', { keys: done.keys, apps: done.apps })}</Dim> : null}
        <ErrorText>{error}</ErrorText>
      </Card>
    </Screen>
  );
}
