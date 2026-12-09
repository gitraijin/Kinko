import { Alert, StyleSheet, View } from 'react-native';

import { AppIcon } from '@/components/AppIcon';
import { ResultBadge } from '@/components/ResultBadge';
import { Button, Card, Dim, Header, Screen, Txt } from '@/components/ui';
import { useLoad } from '@/lib/data';
import { dateTime, requestLabel } from '@/lib/format';
import { usePreferences } from '@/lib/preferences';
import { signer } from '@signer';
import { makeStyles } from '@/theme';

export default function Activity() {
  const { t, lang } = usePreferences();
  const s = useStyles();
  const { data, reload } = useLoad(async () => {
    const [log, apps] = await Promise.all([signer().getLog(null, 300), signer().getApps()]);
    return { log, apps: new Map(apps.map((a) => [a.id, a])) };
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

  return (
    <Screen>
      <Header title={t('activity.title')} />
      <Card>
        {data?.log.length === 0 ? <Dim>{t('activity.empty')}</Dim> : null}
        {data?.log.map((e, i) => {
          const app = data.apps.get(e.appId);
          const key = app?.key ?? e.appId.split('|')[0];
          const name = app?.name ?? key;
          return (
            <View key={`${e.time}-${i}`} style={s.row}>
              <AppIcon appKey={key} name={name} size={36} />
              <View style={s.flex}>
                <Txt numberOfLines={1}>{name}</Txt>
                <Dim numberOfLines={1} style={s.small}>
                  {requestLabel(t, e.type, e.kind)}
                </Dim>
                {e.detail ? (
                  <Dim numberOfLines={1} style={s.small}>
                    {e.detail}
                  </Dim>
                ) : null}
              </View>
              <View style={s.right}>
                <ResultBadge result={e.result} />
                <Dim style={s.small}>{dateTime(e.time, lang)}</Dim>
              </View>
            </View>
          );
        })}
      </Card>
      {data && data.log.length > 0 ? <Button label={t('activity.clear')} variant="danger" onPress={clear} /> : null}
    </Screen>
  );
}

const useStyles = makeStyles(() =>
  StyleSheet.create({
    row: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 6 },
    flex: { flex: 1 },
    right: { alignItems: 'flex-end', gap: 2 },
    small: { fontSize: 12, lineHeight: 16 },
  }),
);
