import { router, useFocusEffect } from 'expo-router';
import { useCallback, useEffect, useState } from 'react';
import { Platform, StyleSheet } from 'react-native';

import { AppIcon } from '@/components/AppIcon';
import { Badge, Card, Dim, Row } from '@/components/ui';
import { countdown, requestLabel, useNow } from '@/lib/format';
import { useT } from '@/lib/preferences';
import { onPendingChanged, type PendingRequest, signer } from '@signer';
import { makeStyles, space } from '@/theme';

/** NIP-46 requests are dropped after this (Session.BUNKER_EXPIRY). */
const EXPIRY_MS = 3 * 60_000;

/**
 * Requests that wait for a decision (NIP-46 / Kinko Gate). The notification is
 * easy to miss when one comes right after another approval: here it stays
 * until it is decided or expires.
 */
export function PendingCard() {
  const t = useT();
  const s = useStyles();
  const [pending, setPending] = useState<PendingRequest[]>([]);
  const now = useNow(pending.length > 0);

  const refresh = useCallback(() => {
    signer()
      .getPending()
      .then((list) => setPending(list.filter((r) => r.bunker)))
      .catch(() => {});
  }, []);

  useEffect(() => {
    const sub = onPendingChanged(refresh);
    return () => sub?.remove();
  }, [refresh]);

  useFocusEffect(
    useCallback(() => {
      refresh();
      // Expired requests leave the native queue when it is read.
      const timer = setInterval(refresh, 10_000);
      return () => clearInterval(timer);
    }, [refresh]),
  );

  const open = () => {
    if (Platform.OS === 'web') router.push('/sign');
    else signer().openPending().catch(() => {});
  };

  const live = pending.filter((r) => r.receivedAt + EXPIRY_MS > now);
  if (live.length === 0) return null;

  return (
    <Card style={s.card} label={t('home.pending')} right={<Badge label={String(live.length)} />}>
      {live.map((r) => (
        <Row
          key={r.id}
          left={<AppIcon appKey={r.appKey} name={r.appName} size={40} />}
          title={gateTitle(r) || r.appName}
          titleLines={2}
          subtitle={[
            gateTitle(r) ? r.appName : null,
            r.type === 'pay_invoice' && r.payment ? `${r.payment.sats} sats` : requestLabel(t, r.type, r.kind),
            t('home.pendingLeft', { time: countdown(r.receivedAt + EXPIRY_MS, now) }),
          ]
            .filter(Boolean)
            .join(' · ')}
          onPress={open}
        />
      ))}
      <Dim style={s.hint}>{t('home.pendingHint')}</Dim>
    </Card>
  );
}

/** Kinko Gate (kind 21027): the service or machine that is logged in to. */
function gateTitle(r: PendingRequest): string {
  if (r.type !== 'sign_event' || r.kind !== 21027) return '';
  try {
    const tags: string[][] = JSON.parse(r.content).tags ?? [];
    const tag = (name: string) => tags.find((x) => x[0] === name)?.[1] ?? '';
    return tag('action') === 'ssh'
      ? [tag('login'), tag('machine') || tag('target')].filter(Boolean).join('@')
      : tag('service') || tag('target') || tag('machine');
  } catch {
    return '';
  }
}

const useStyles = makeStyles((c) =>
  StyleSheet.create({
    card: { borderWidth: 1.5, borderColor: c.primary, gap: 0 },
    hint: { fontSize: 12, lineHeight: 16, marginTop: space.xs },
  }),
);
