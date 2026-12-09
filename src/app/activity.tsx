import { useState } from 'react';
import { Alert, StyleSheet, Text, View } from 'react-native';

import { AppIcon } from '@/components/AppIcon';
import { LogItem } from '@/components/LogItem';
import { Badge, Button, Card, Dim, Header, Row, Screen, Segmented } from '@/components/ui';
import { useLoad } from '@/lib/data';
import { ago } from '@/lib/format';
import { usePreferences } from '@/lib/preferences';
import { type LogEntry, signer } from '@signer';
import { fonts, makeStyles, space, useTheme } from '@/theme';

type View_ = 'apps' | 'timeline';

export default function Activity() {
  const { t } = usePreferences();
  const s = useStyles();
  const { colors } = useTheme();
  const [view, setView] = useState<View_>('apps');
  const [open, setOpen] = useState<Set<string>>(new Set());
  const { data, reload } = useLoad(async () => {
    const [log, apps, accounts] = await Promise.all([signer().getLog(null, 500), signer().getApps(), signer().getAccounts()]);
    return { log, apps: new Map(apps.map((a) => [a.id, a])), accounts: new Map(accounts.map((a) => [a.pubkey, a.name])) };
  });

  const clear = () =>
    Alert.alert(t('activity.clear'), t('activity.clearConfirm'), [
      { text: t('common.cancel'), style: 'cancel' },
      {
        text: t('common.delete'),
        style: 'destructive',
        onPress: async () => {
          await signer().clearLog(null);
          reload();
        },
      },
    ]);

  const info = (e: LogEntry) => {
    const app = data?.apps.get(e.appId);
    const key = app?.key ?? e.appId.split('|')[0];
    return { key, name: app?.name ?? key, account: data?.accounts.get(e.appId.split('|')[1] ?? '') };
  };

  // Entries of the same app (by name, all accounts) under one row, newest app first.
  const groups = new Map<string, { name: string; key: string; entries: LogEntry[] }>();
  for (const e of data?.log ?? []) {
    const { key, name } = info(e);
    const id = name.trim().toLowerCase();
    const g = groups.get(id) ?? { name, key, entries: [] };
    g.entries.push(e);
    groups.set(id, g);
  }

  const toggle = (id: string) =>
    setOpen((old) => {
      const next = new Set(old);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });

  return (
    <Screen onRefresh={reload}>
      <Header title={t('activity.title')} />
      {data && data.log.length > 0 ? (
        <Segmented<View_>
          options={[
            { value: 'apps', label: t('activity.byApp') },
            { value: 'timeline', label: t('activity.timeline') },
          ]}
          value={view}
          onChange={setView}
        />
      ) : null}
      <Card>
        {data?.log.length === 0 ? <Dim>{t('activity.empty')}</Dim> : null}
        {view === 'timeline'
          ? data?.log.map((e, i) => {
              const { key, name, account } = info(e);
              return <LogItem key={`${e.time}-${i}`} entry={e} appName={name} appKey={key} accountName={account} showApp />;
            })
          : [...groups.entries()].map(([id, g]) => {
              const ok = g.entries.filter((e) => e.result === 'approved' || e.result === 'auto').length;
              const no = g.entries.length - ok;
              const isOpen = open.has(id);
              return (
                <View key={id}>
                  <Row
                    left={<AppIcon appKey={g.key} name={g.name} />}
                    title={g.name}
                    subtitle={[g.entries.length === 1 ? t('activity.entry') : t('activity.entries', { n: g.entries.length }), ago(t, g.entries[0].time)].join(' · ')}
                    right={
                      <View style={s.inline}>
                        {ok ? <Badge label={`✓ ${ok}`} color={colors.success} /> : null}
                        {no ? <Badge label={`✕ ${no}`} color={colors.danger} /> : null}
                        <Text style={s.caret}>{isOpen ? '▴' : '▾'}</Text>
                      </View>
                    }
                    onPress={() => toggle(id)}
                  />
                  {isOpen ? (
                    <View style={s.nested}>
                      {g.entries.map((e, i) => (
                        <LogItem key={`${e.time}-${i}`} entry={e} accountName={info(e).account} />
                      ))}
                    </View>
                  ) : null}
                </View>
              );
            })}
      </Card>
      {data && data.log.length > 0 ? <Button label={t('activity.clear')} variant="danger" onPress={clear} /> : null}
    </Screen>
  );
}

const useStyles = makeStyles((c) =>
  StyleSheet.create({
    inline: { flexDirection: 'row', alignItems: 'center', gap: 6 },
    caret: { fontSize: 16, color: c.textDim, fontFamily: fonts.medium, paddingLeft: 2 },
    nested: { marginLeft: space.md, paddingLeft: space.sm, borderLeftWidth: 2, borderLeftColor: c.raised, marginBottom: space.xs },
  }),
);
