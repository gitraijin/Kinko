import * as Clipboard from 'expo-clipboard';
import { router } from 'expo-router';
import { useState } from 'react';

import { Button, Card, Dim, ErrorText, Header, Input, Label, Screen } from '@/components/ui';
import { errorText } from '@/lib/data';
import { useT } from '@/lib/preferences';
import { signer } from '@signer';

export default function Import() {
  const t = useT();
  const [name, setName] = useState('');
  const [secret, setSecret] = useState('');
  const [password, setPassword] = useState('');
  const encrypted = signer().isNcryptsec(secret);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const submit = async () => {
    setError(null);
    if (!encrypted && !signer().isValidSecret(secret)) {
      setError(t('import.invalid'));
      return;
    }
    setBusy(true);
    try {
      const count = (await signer().getAccounts()).length;
      const label = name.trim() || (count === 0 ? t('welcome.defaultName') : t('accounts.newName', { n: count + 1 }));
      if (encrypted) {
        try {
          await signer().importNcryptsec(secret.trim(), password, label);
        } catch {
          setError(t('ncrypt.wrong'));
          return;
        }
      } else {
        await signer().importAccount(secret.trim(), label);
      }
      setSecret('');
      setPassword('');
      router.dismissTo('/');
    } catch (e) {
      setError(errorText(e));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Screen footer={<Button label={t('import.button')} onPress={submit} loading={busy} disabled={!secret.trim() || (encrypted && !password)} />}>
      <Header title={t('import.title')} />
      <Card>
        <Label>{t('import.name')}</Label>
        <Input value={name} onChangeText={setName} placeholder={t('import.namePlaceholder')} autoCapitalize="words" />
        <Label>{t('import.secret')}</Label>
        <Input
          value={secret}
          onChangeText={setSecret}
          placeholder={t('import.secretPlaceholder')}
          secureTextEntry
          importantForAutofill="no"
        />
        <Button
          label={t('common.paste')}
          variant="ghost"
          onPress={async () => setSecret((await Clipboard.getStringAsync()).trim())}
        />
        {encrypted ? (
          <>
            <Label>{t('ncrypt.password')}</Label>
            <Input value={password} onChangeText={setPassword} secureTextEntry importantForAutofill="no" onSubmitEditing={submit} />
            <Dim>{t('ncrypt.importHint')}</Dim>
          </>
        ) : null}
        <ErrorText>{error}</ErrorText>
        <Dim>{t('import.hint')}</Dim>
      </Card>
    </Screen>
  );
}
