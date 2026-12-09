import { useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';

import { ago, kindName, requestLabel, shortKey } from '@/lib/format';
import { usePreferences } from '@/lib/preferences';
import type { LogEntry } from '@signer';
import { fonts, makeStyles, space } from '@/theme';

import { AppIcon } from './AppIcon';
import { ResultBadge } from './ResultBadge';
import { Dim, Txt } from './ui';

/**
 * One activity entry. Tap for the details: exact time, account, request,
 * the full text (for server logins: service, machine, origin).
 */
export function LogItem({
  entry,
  appName,
  appKey,
  accountName,
  showApp = false,
}: {
  entry: LogEntry;
  appName?: string;
  appKey?: string;
  accountName?: string;
  showApp?: boolean;
}) {
  const { t, lang } = usePreferences();
  const s = useStyles();
  const [open, setOpen] = useState(false);
  const pubkey = entry.appId.split('|')[1] ?? '';
  const rows: [string, string][] = [
    [t('activity.time'), new Date(entry.time).toLocaleString(lang, { dateStyle: 'medium', timeStyle: 'medium' })],
    [t('activity.request'), requestLabel(t, entry.type, entry.kind)],
    ...(entry.kind >= 0 ? ([[t('activity.kind'), `${kindName(t, entry.kind)} (${entry.kind})`]] as [string, string][]) : []),
    [t('app.account'), accountName ?? shortKey(pubkey, 8, 6)],
    ...(showApp && appName ? ([[t('activity.app'), appName]] as [string, string][]) : []),
    ...(entry.detail ? ([[t('activity.detail'), entry.detail]] as [string, string][]) : []),
  ];
  // Server logins (Kinko Gate): "Grafana – monitor.raijinhub.com (monitor01) – login from …" → service first.
  const gate = entry.kind === 21027 && entry.detail ? entry.detail.split(' – ') : null;
  const what = gate ? gate[0] : requestLabel(t, entry.type, entry.kind);
  const more = gate ? gate.slice(1).join(' · ') : entry.detail;
  return (
    <Pressable onPress={() => setOpen(!open)} style={({ pressed }) => [s.wrap, pressed && s.pressed]} accessibilityRole="button">
      <View style={s.row}>
        {showApp ? <AppIcon appKey={appKey ?? ''} name={appName ?? '?'} size={36} /> : null}
        <View style={s.flex}>
          <Txt numberOfLines={1}>{showApp ? (appName ?? '?') : what}</Txt>
          <Dim numberOfLines={open ? undefined : 1} style={s.small}>
            {[showApp ? what : null, more || null].filter(Boolean).join(' · ') || ' '}
          </Dim>
        </View>
        <View style={s.right}>
          <ResultBadge result={entry.result} />
          <Dim style={s.small}>{ago(t, entry.time)}</Dim>
        </View>
      </View>
      {open ? (
        <View style={s.details}>
          {rows.map(([k, v]) => (
            <View key={k} style={s.detailRow}>
              <Text style={s.detailKey}>{k}</Text>
              <Text style={s.detailValue} selectable>
                {v}
              </Text>
            </View>
          ))}
        </View>
      ) : null}
    </Pressable>
  );
}

const useStyles = makeStyles((c) =>
  StyleSheet.create({
    wrap: { paddingVertical: 6 },
    row: { flexDirection: 'row', alignItems: 'center', gap: 12 },
    flex: { flex: 1 },
    right: { alignItems: 'flex-end', gap: 2 },
    small: { fontSize: 12, lineHeight: 16 },
    pressed: { opacity: 0.65 },
    details: { backgroundColor: c.raised, borderRadius: 14, padding: space.sm + 4, gap: 4, marginTop: space.sm },
    detailRow: { flexDirection: 'row', gap: space.sm },
    detailKey: { width: 92, fontFamily: fonts.medium, fontSize: 12, color: c.textDim },
    detailValue: { flex: 1, fontFamily: fonts.regular, fontSize: 12, color: c.text },
  }),
);
