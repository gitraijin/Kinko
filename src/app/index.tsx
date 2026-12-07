import * as Clipboard from 'expo-clipboard';
import { Redirect, router } from 'expo-router';
import { useState } from 'react';
import { StyleSheet, View } from 'react-native';

import { AppIcon } from '@/components/AppIcon';
import { Avatar } from '@/components/Avatar';
import { BrandMark } from '@/components/BrandMark';
import { Badge, Button, Card, Dim, ErrorText, IconButton, Label, Row, Screen, Title, Txt } from '@/components/ui';
import { useBunker } from '@/lib/bunker';
import { useLoad } from '@/lib/data';
import { ago, shortKey } from '@/lib/format';
import { useT } from '@/lib/preferences';
import { useProfiles } from '@/lib/profiles';
import { signer } from '@signer';
import { fonts, makeStyles, space, useTheme } from '@/theme';

export default function Home() {
  const t = useT();
  const s = useStyles();
  const { colors } = useTheme();
  const { bunker } = useBunker();
  const [pubkeys, setPubkeys] = useState<string[]>([]);
  const [pasteError, setPasteError] = useState(false);
  const profiles = useProfiles(pubkeys);
  const { data } = useLoad(async () => {
    const [accounts, apps] = await Promise.all([signer().getAccounts(), signer().getApps()]);
    setPubkeys(accounts.map((a) => a.pubkey));
    return { accounts, apps };
  });

  if (!data) return null;
  if (data.accounts.length === 0) return <Redirect href="/welcome" />;

  const main = data.accounts[0];
  const names = new Map(data.accounts.map((a) => [a.pubkey, a.name]));
  const several = data.accounts.length > 1;

  return (
    <Screen>
      <View style={s.top}>
        <BrandMark size={34} color={colors.primary} />
        <Title style={s.brand}>Kinko</Title>
        <IconButton glyph="◷" label={t('home.activity')} onPress={() => router.push('/activity')} />
        <IconButton glyph="⚙" label={t('home.settings')} onPress={() => router.push('/settings')} />
      </View>

      <Card style={s.accountCard}>
        <Row
          left={<Avatar name={main.name} profile={profiles[main.pubkey]} />}
          title={main.name}
          subtitle={[profiles[main.pubkey]?.name, shortKey(main.npub, 10, 6)].filter(Boolean).join(' · ')}
          onPress={() => router.push({ pathname: '/account/[pubkey]', params: { pubkey: main.pubkey } })}
        />
        <Row
          title={t('home.accounts')}
          right={<Badge label={String(data.accounts.length)} />}
          onPress={() => router.push('/accounts')}
        />
      </Card>

      <Card style={s.accountCard}>
        <Row
          title={t('bunker.title')}
          subtitle={
            bunker?.killSwitch
              ? t('bunker.killActive')
              : bunker?.enabled
                ? t('bunker.relaysConnected', { n: bunker.status.filter((r) => r.connected).length, m: bunker.status.length })
                : t('bunker.off')
          }
          left={<View style={[s.dot, { backgroundColor: bunker?.killSwitch ? colors.danger : bunker?.enabled ? colors.success : colors.textFaint }]} />}
          onPress={() => router.push('/bunker')}
        />
      </Card>

      <Card style={s.connect}>
        <Txt style={s.emptyTitle}>{t('home.connect')}</Txt>
        <Dim>{t('home.connectText')}</Dim>
        <Button label={t('home.scan')} onPress={() => router.push({ pathname: '/scan', params: { next: 'nostrconnect' } })} />
        <View style={s.buttons}>
          <Button
            label={t('home.paste')}
            variant="secondary"
            style={s.half}
            onPress={async () => {
              const text = (await Clipboard.getStringAsync()).trim();
              setPasteError(!text.startsWith('nostrconnect://'));
              if (text.startsWith('nostrconnect://')) router.push({ pathname: '/nostrconnect', params: { uri: text } });
            }}
          />
          <Button label={t('home.newBunker')} variant="secondary" style={s.half} onPress={() => router.push('/bunker-new')} />
        </View>
        {pasteError ? <ErrorText>{t('home.noLink')}</ErrorText> : null}
      </Card>

      <Label style={s.section}>{t('home.apps')}</Label>
      {data.apps.length === 0 ? (
        <Card>
          <Txt style={s.emptyTitle}>{t('home.noApps')}</Txt>
          <Dim>{t('home.noAppsText')}</Dim>
        </Card>
      ) : (
        <Card>
          {data.apps.map((app) => (
            <Row
              key={app.id}
              left={<AppIcon appKey={app.key} name={app.name} />}
              title={app.name}
              subtitle={[
                app.nip46 ? t('app.nip46') : null,
                several ? names.get(app.pubkey) : null,
                app.policy === 'basic' ? t('policy.basic') : t('policy.manual'),
                t('home.lastUsed', { when: ago(t, app.lastUsed) }),
              ]
                .filter(Boolean)
                .join(' · ')}
              onPress={() => router.push({ pathname: '/app/[id]', params: { id: app.id } })}
            />
          ))}
        </Card>
      )}
    </Screen>
  );
}

const useStyles = makeStyles((c) =>
  StyleSheet.create({
    top: { flexDirection: 'row', alignItems: 'center', gap: 10, paddingVertical: space.sm },
    brand: { flex: 1 },
    accountCard: { gap: 0 },
    section: { marginTop: space.sm, marginLeft: space.sm },
    dot: { width: 12, height: 12, borderRadius: 6, marginHorizontal: 16 },
    emptyTitle: { fontFamily: fonts.bold, fontSize: 17 },
    connect: { gap: space.sm },
    buttons: { flexDirection: 'row', gap: space.sm },
    half: { flex: 1 },
  }),
);
