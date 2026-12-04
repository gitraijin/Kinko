import { router } from 'expo-router';
import { useState } from 'react';
import { StyleSheet, View } from 'react-native';

import { Badge, Button, Card, ErrorText, Header, Row, Screen, Txt } from '@/components/ui';
import { errorText, useLoad } from '@/lib/data';
import { shortKey } from '@/lib/format';
import { useT } from '@/lib/preferences';
import { signer } from '@signer';
import { fonts, makeStyles } from '@/theme';

export default function Accounts() {
  const t = useT();
  const s = useStyles();
  const { data: accounts } = useLoad(() => signer().getAccounts());
  const [error, setError] = useState<string | null>(null);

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
            left={<View style={s.avatar}><Txt style={s.avatarText}>{a.name.slice(0, 1).toUpperCase()}</Txt></View>}
            title={a.name}
            subtitle={shortKey(a.npub, 14, 8)}
            right={i === 0 ? <Badge label={t('accounts.default')} /> : undefined}
            onPress={() => router.push({ pathname: '/account/[pubkey]', params: { pubkey: a.pubkey } })}
          />
        ))}
      </Card>
    </Screen>
  );
}

const useStyles = makeStyles((c) =>
  StyleSheet.create({
    avatar: { width: 40, height: 40, borderRadius: 20, backgroundColor: c.raised, alignItems: 'center', justifyContent: 'center' },
    avatarText: { color: c.primary, fontFamily: fonts.bold, fontSize: 18 },
  }),
);
