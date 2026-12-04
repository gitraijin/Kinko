import { router } from 'expo-router';
import { useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';

import { Badge, Button, Card, Dim, ErrorText, Header, Input, Row, Screen, ToggleRow, Txt } from '@/components/ui';
import { useBunker } from '@/lib/bunker';
import { errorText } from '@/lib/data';
import { ago } from '@/lib/format';
import { ensureNotifications } from '@/lib/permissions';
import { useT } from '@/lib/preferences';
import { signer } from '@signer';
import { fonts, makeStyles, space, useTheme } from '@/theme';

export default function BunkerScreen() {
  const t = useT();
  const s = useStyles();
  const { colors } = useTheme();
  const { bunker, reload } = useBunker();
  const [relay, setRelay] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [notify, setNotify] = useState(true);

  if (!bunker) return null;
  const connected = bunker.status.filter((r) => r.connected).length;
  const battery = signer().isIgnoringBatteryOptimizations();

  const toggle = async (on: boolean) => {
    if (on) setNotify(await ensureNotifications());
    await signer().setBunkerEnabled(on);
    reload();
  };

  const saveRelays = async (list: string[]) => {
    setError(null);
    try {
      await signer().setBunkerRelays(list);
      reload();
    } catch (e) {
      setError(errorText(e));
    }
  };

  const addRelay = () => {
    const url = relay.trim().replace(/\/+$/, '');
    if (!/^wss?:\/\/[^\s]+$/i.test(url)) return;
    setRelay('');
    saveRelays([...bunker.relays, url]);
  };

  return (
    <Screen>
      <Header title={t('bunker.title')} />
      <Dim>{t('bunker.text')}</Dim>

      <Card>
        <ToggleRow
          title={t('bunker.enabled')}
          subtitle={bunker.running ? t('bunker.relaysConnected', { n: connected, m: bunker.status.length }) : t('bunker.enabledText')}
          value={bunker.enabled}
          onChange={toggle}
        />
        <ToggleRow
          title={t('bunker.killSwitch')}
          subtitle={t('bunker.killSwitchText')}
          value={bunker.killSwitch}
          onChange={async (on) => {
            await signer().setKillSwitch(on);
            reload();
          }}
        />
        {bunker.killSwitch ? <Txt style={{ color: colors.danger }}>{t('bunker.killActive')}</Txt> : null}
        {!notify ? <Txt style={{ color: colors.warning }}>{t('bunker.notifications')}</Txt> : null}
      </Card>

      {bunker.enabled && !battery ? (
        <Card>
          <Txt style={s.strong}>{t('bunker.battery')}</Txt>
          <Dim>{t('bunker.batteryText')}</Dim>
          <Button label={t('bunker.battery')} variant="secondary" onPress={() => signer().requestIgnoreBatteryOptimizations()} />
        </Card>
      ) : null}

      <Card>
        <Row title={t('bunker.new')} subtitle={t('bunker.newText')} onPress={() => router.push('/bunker-new')} />
        <Row title={t('bunker.nostrconnect')} subtitle={t('bunker.nostrconnectText')} onPress={() => router.push('/nostrconnect')} />
      </Card>

      {bunker.status.length > 0 ? (
        <Card label={t('bunker.relays')} right={<Text style={s.link} onPress={() => signer().reconnectBunker()}>{t('bunker.reconnect')}</Text>}>
          {bunker.status.map((r) => (
            <View key={r.url} style={s.relayRow}>
              <View style={[s.dot, { backgroundColor: r.connected ? colors.success : colors.danger }]} />
              <Txt style={s.flex} numberOfLines={1}>
                {r.url.replace(/^wss?:\/\//, '')}
              </Txt>
              <Dim style={s.small}>
                {r.connected ? `${r.latency} ms` : '—'} · S:{r.sent}
                {r.errors ? ` E:${r.errors}` : ''}
              </Dim>
            </View>
          ))}
        </Card>
      ) : null}

      <Card label={t('bunker.relays')}>
        <Dim>{t('bunker.relaysHint')}</Dim>
        {bunker.relays.map((url) => (
          <View key={url} style={s.relayRow}>
            <Txt style={s.flex} numberOfLines={1}>
              {url}
            </Txt>
            <Pressable hitSlop={10} onPress={() => saveRelays(bunker.relays.filter((r) => r !== url))}>
              <Text style={s.remove}>×</Text>
            </Pressable>
          </View>
        ))}
        <View style={s.addRow}>
          <Input style={s.flex} value={relay} onChangeText={setRelay} placeholder={t('bunker.relayPlaceholder')} keyboardType="url" onSubmitEditing={addRelay} />
          <Button label={t('bunker.addRelay')} variant="secondary" onPress={addRelay} disabled={!relay.trim()} />
        </View>
        <Button label={t('bunker.resetRelays')} variant="ghost" onPress={() => saveRelays(bunker.defaultRelays)} />
        <ErrorText>{error}</ErrorText>
      </Card>

      {bunker.invites.length > 0 ? (
        <Card label={t('bunker.invites')}>
          <Dim>{t('bunker.invitesHint')}</Dim>
          {bunker.invites.map((inv) => (
            <Row
              key={inv.secret}
              title={inv.name}
              subtitle={ago(t, inv.createdAt)}
              onPress={() => router.push({ pathname: '/bunker-new', params: { secret: inv.secret } })}
              right={
                <View style={s.inviteRight}>
                  <Badge label="bunker://" />
                  <Pressable hitSlop={10} onPress={async () => { await signer().deleteBunkerInvite(inv.secret); reload(); }}>
                    <Text style={s.remove}>×</Text>
                  </Pressable>
                </View>
              }
            />
          ))}
        </Card>
      ) : null}
    </Screen>
  );
}

const useStyles = makeStyles((c) =>
  StyleSheet.create({
    strong: { fontFamily: fonts.bold },
    link: { fontFamily: fonts.bold, color: c.primary, fontSize: 14 },
    relayRow: { flexDirection: 'row', alignItems: 'center', gap: 10, paddingVertical: 6 },
    dot: { width: 10, height: 10, borderRadius: 5 },
    flex: { flex: 1 },
    small: { fontSize: 13 },
    remove: { fontSize: 24, color: c.textFaint, fontFamily: fonts.medium, paddingHorizontal: 4 },
    addRow: { flexDirection: 'row', alignItems: 'center', gap: space.sm },
    inviteRight: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  }),
);
