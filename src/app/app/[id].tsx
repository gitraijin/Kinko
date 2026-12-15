import { router, useLocalSearchParams } from 'expo-router';
import { Alert, Pressable, StyleSheet, Text, View } from 'react-native';

import { AppIcon } from '@/components/AppIcon';
import { LogItem } from '@/components/LogItem';
import { SessionTimer } from '@/components/SessionTimer';
import { Badge, Button, Card, Chips, Dim, Header, Label, Row, Screen, Segmented } from '@/components/ui';
import { useLoad } from '@/lib/data';
import { dateTime, requestLabel, shortKey, useNow } from '@/lib/format';
import { usePreferences } from '@/lib/preferences';
import { useSessionActions } from '@/lib/sessions';
import { type Budget, type Policy, signer } from '@signer';
import { fonts, makeStyles, useTheme } from '@/theme';

export default function AppScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const { t, lang } = usePreferences();
  const s = useStyles();
  const { colors } = useTheme();
  const { data, reload } = useLoad(async () => {
    const [app, permissions, log, accounts, budget, wallets] = await Promise.all([
      signer().getApp(id),
      signer().getPermissions(id),
      signer().getLog(id, 30),
      signer().getAccounts(),
      signer().getBudget(id),
      signer().getWallets(),
    ]);
    return {
      app,
      permissions,
      log,
      budget,
      hasWallet: wallets.length > 0,
      account: accounts.find((a) => a.pubkey === app?.pubkey),
      timed: permissions.some((p) => p.until > Date.now()),
    };
  }, id);
  const now = useNow(!!data?.timed);
  const actions = useSessionActions(reload, now);

  if (!data?.app) return null;
  const { app, permissions, log, account } = data;

  const setPolicy = async (policy: Policy) => {
    await signer().updateApp(app.id, null, policy);
    reload();
  };

  const remove = () =>
    Alert.alert(t('app.remove'), t('app.removeConfirm', { name: app.name }), [
      { text: t('common.cancel'), style: 'cancel' },
      {
        text: t('app.remove'),
        style: 'destructive',
        onPress: async () => {
          await signer().deleteApp(app.id);
          router.back();
        },
      },
    ]);

  return (
    <Screen onRefresh={reload}>
      <Header title={app.name} />
      <Card>
        <Row
          left={<AppIcon appKey={app.key} name={app.name} size={52} />}
          title={app.name}
          subtitle={
            app.web ? app.key.replace('web:', '') : app.nip46 ? `NIP-46 · ${shortKey(app.key.replace('nip46:', ''), 8, 6)}` : app.key
          }
        />
        {app.nip46 && app.relays.length ? (
          <Row title={t('app.relays')} subtitle={app.relays.map((r) => r.replace(/^wss?:\/\//, '')).join(', ')} />
        ) : null}
        <Row
          title={t('app.account')}
          subtitle={account ? `${account.name} · ${shortKey(account.npub, 12, 6)}` : shortKey(app.pubkey)}
          onPress={
            account
              ? () =>
                  router.push({
                    pathname: '/account/[pubkey]',
                    params: { pubkey: account.pubkey },
                  })
              : undefined
          }
        />
      </Card>

      <Card label={t('app.policy')}>
        <Segmented<Policy>
          options={[
            { value: 'basic', label: t('policy.basic') },
            { value: 'manual', label: t('policy.manual') },
          ]}
          value={app.policy}
          onChange={setPolicy}
        />
        <Dim>{app.policy === 'basic' ? t('policy.basicText') : t('policy.manualText')}</Dim>
      </Card>

      <BudgetCard appId={app.id} budget={data.budget} hasWallet={data.hasWallet} onChange={reload} />

      <Card label={t('app.rules')}>
        {permissions.length === 0 ? <Dim>{t('app.noRules')}</Dim> : null}
        {permissions.map((p) => (
          <Row
            key={`${p.type}:${p.kind}:${p.scope}`}
            title={p.label || requestLabel(t, p.type, p.kind)}
            subtitle={[
              p.label ? requestLabel(t, p.type, p.kind) : null,
              !p.until ? t('app.forever') : p.until > now ? t('app.until', { time: dateTime(p.until, lang) }) : t('app.expired'),
            ]
              .filter(Boolean)
              .join(' · ')}
            right={
              <View style={s.ruleRight}>
                {p.until > now ? (
                  <SessionTimer
                    until={p.until}
                    now={now}
                    small
                    rejected={!p.allow}
                    onPress={() => actions.choose({ ...p, appId: app.id }, p.label || requestLabel(t, p.type, p.kind))}
                    onExtend={(ms) => actions.extend({ ...p, appId: app.id }, ms)}
                  />
                ) : null}
                <Pressable
                  onPress={async () => {
                    await signer().setPermission(app.id, p.type, p.kind, !p.allow, p.until, p.scope);
                    reload();
                  }}>
                  <Badge label={p.allow ? t('app.allowed') : t('app.rejected')} color={p.allow ? colors.success : colors.danger} />
                </Pressable>
                <Pressable
                  hitSlop={10}
                  accessibilityLabel={t('common.delete')}
                  onPress={async () => {
                    await signer().deletePermission(app.id, p.type, p.kind, p.scope);
                    reload();
                  }}>
                  <Text style={s.remove}>×</Text>
                </Pressable>
              </View>
            }
          />
        ))}
      </Card>

      <Card label={t('app.activity')}>
        {log.length === 0 ? <Dim>{t('activity.empty')}</Dim> : null}
        {log.map((e, i) => (
          <LogItem key={`${e.time}-${i}`} entry={e} accountName={account?.name} />
        ))}
      </Card>

      <Button label={t('app.remove')} variant="danger" onPress={remove} />
      {actions.sheet}
    </Screen>
  );
}

/** Sats a day an app may pay without asking; 0 = always ask. */
const BUDGETS = [0, 1_000, 5_000, 21_000, 100_000];

function BudgetCard({ appId, budget, hasWallet, onChange }: { appId: string; budget: Budget; hasWallet: boolean; onChange: () => void }) {
  const { t, lang } = usePreferences();
  const sats = (n: number) => n.toLocaleString(lang);
  const perDay = budget.perDay;
  const perPaymentOptions = BUDGETS.filter((n) => n > 0 && n <= perDay);
  const set = async (payment: number, day: number) => {
    await signer().setBudget(appId, payment, day);
    onChange();
  };
  return (
    <Card label={t('budget.title')}>
      {!hasWallet ? <Dim>{t('budget.noWallet')}</Dim> : null}
      <Dim>{t('budget.text')}</Dim>
      <Label>{t('budget.perDay')}</Label>
      <Chips<string>
        options={BUDGETS.map((n) => ({ value: String(n), label: n ? sats(n) : t('budget.off') }))}
        value={String(perDay)}
        onChange={(v) => {
          const day = Number(v);
          // A new daily budget keeps the per-payment limit if it still fits.
          set(Math.min(budget.perPayment || day, day), day);
        }}
      />
      {perDay > 0 ? (
        <>
          <Label>{t('budget.perPayment')}</Label>
          <Chips<string>
            options={perPaymentOptions.map((n) => ({ value: String(n), label: sats(n) }))}
            value={String(budget.perPayment)}
            onChange={(v) => set(Number(v), perDay)}
          />
        </>
      ) : null}
      {budget.spentToday > 0 ? <Dim>{t('budget.spent', { n: sats(budget.spentToday) })}</Dim> : null}
    </Card>
  );
}

const useStyles = makeStyles((c) =>
  StyleSheet.create({
    ruleRight: { flexDirection: 'row', alignItems: 'center', gap: 12 },
    remove: {
      fontSize: 24,
      color: c.textFaint,
      fontFamily: fonts.medium,
      paddingHorizontal: 4,
    },
    logRow: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 12,
      paddingVertical: 6,
    },
    logRight: { alignItems: 'flex-end', gap: 2 },
    flex: { flex: 1 },
    small: { fontSize: 12, lineHeight: 16 },
  }),
);
