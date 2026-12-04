import { router } from 'expo-router';
import { useState } from 'react';

import { Avatar } from '@/components/Avatar';
import { Badge, Button, Card, ErrorText, Header, Row, Screen } from '@/components/ui';
import { errorText, useLoad } from '@/lib/data';
import { shortKey } from '@/lib/format';
import { useT } from '@/lib/preferences';
import { useProfiles } from '@/lib/profiles';
import { signer } from '@signer';

export default function Accounts() {
  const t = useT();
  const { data: accounts } = useLoad(() => signer().getAccounts());
  const [error, setError] = useState<string | null>(null);
  const profiles = useProfiles((accounts ?? []).map((a) => a.pubkey));

  const create = async () => {
    try {
      const a = await signer().createAccount(t('accounts.newName', { n: (accounts?.length ?? 0) + 1 }));
      router.push({ pathname: '/account/[pubkey]', params: { pubkey: a.pubkey, fresh: '1' } });
    } catch (e) {
      setError(errorText(e));
    }
  };

  return (
    <Screen
      footer={
        <>
          <ErrorText>{error}</ErrorText>
          <Button label={t('accounts.create')} onPress={create} />
          <Button label={t('accounts.import')} variant="secondary" onPress={() => router.push('/import')} />
        </>
      }>
      <Header title={t('accounts.title')} />
      <Card>
        {(accounts ?? []).map((a, i) => (
          <Row
            key={a.pubkey}
            left={<Avatar name={a.name} profile={profiles[a.pubkey]} size={40} filled={false} />}
            title={a.name}
            subtitle={[profiles[a.pubkey]?.name, shortKey(a.npub, 10, 6)].filter(Boolean).join(' · ')}
            right={i === 0 ? <Badge label={t('accounts.default')} /> : undefined}
            onPress={() => router.push({ pathname: '/account/[pubkey]', params: { pubkey: a.pubkey } })}
          />
        ))}
      </Card>
    </Screen>
  );
}

