import * as Linking from 'expo-linking';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { ActivityIndicator, StyleSheet, View } from 'react-native';

import { AppIcon } from '@/components/AppIcon';
import { BrandMark } from '@/components/BrandMark';
import { Badge, Button, Card, Chips, Dim, ErrorText, Label, Row, Screen, Segmented, Title, ToggleRow, Txt } from '@/components/ui';
import { authenticate } from '@/lib/auth';
import { errorText } from '@/lib/data';
import { REMEMBER_FOR, durationLabel } from '@/lib/durations';
import { dateTime, kindName, requestLabel, SENSITIVE_KINDS, shortKey, useNow } from '@/lib/format';
import type { StringKey } from '@/i18n';
import { usePreferences } from '@/lib/preferences';
import { type Account, onPendingChanged, type PendingRequest, type Policy, type Remember, signer } from '@signer';
import { fonts, makeStyles, space, useTheme } from '@/theme';

/** 'once', 'always', or how long in milliseconds ("3600000"). */
type RememberChoice = string;

function rememberOptions(choice: RememberChoice): { remember: Remember; until: number } {
  if (choice === 'once' || choice === 'always') return { remember: choice, until: 0 };
  return { remember: 'until', until: Date.now() + Number(choice) };
}

/**
 * The approval screen of SignActivity. Shows what the app asks for; the
 * native side answers the app and closes the screen once nothing is open.
 */
export function SignScreen() {
  const [pending, setPending] = useState<PendingRequest[] | null>(null);
  const [accounts, setAccounts] = useState<Account[]>([]);
  // Something was decided here: an empty queue now means "done", not "loading".
  const [decided, setDecided] = useState(false);

  useEffect(() => {
    const refresh = () =>
      Promise.all([signer().getPending(), signer().getAccounts()])
        .then(([p, a]) => {
          setAccounts(a);
          setPending(p);
          if (p.length) setDecided(true);
        })
        .catch(() => setPending((p) => p ?? []));
    refresh();
    const sub = onPendingChanged(refresh);
    return () => sub?.remove();
  }, []);

  // After NIP-46 approvals the screen stays a few seconds: a follow-up request shows up here.
  if (pending?.length === 0 && decided) return <Done />;
  if (pending === null || pending.length === 0) return <Waiting />;
  if (accounts.length === 0) return <NoAccount requests={pending} />;
  const first = pending[0];
  if (first.type === 'get_public_key') return <Connect key={first.id} request={first} accounts={accounts} more={pending.length - 1} />;
  // Payments are always decided one by one.
  if (first.type === 'pay_invoice') return <Pay key={first.id} request={first} more={pending.length - 1} />;
  const sameApp = pending.filter((r) => r.appKey === first.appKey && r.type !== 'get_public_key' && r.type !== 'pay_invoice');
  const more = pending.length - Math.max(1, sameApp.length);
  if (sameApp.length > 1) return <Batch requests={sameApp} accounts={accounts} more={more} />;
  return <Single key={first.id} request={first} accounts={accounts} more={more} />;
}

function useGuard() {
  const { lockApprovals, t } = usePreferences();
  return useCallback(async () => !lockApprovals || (await authenticate(t('sign.unlock'))), [lockApprovals, t]);
}

function Waiting() {
  const s = useStyles();
  const { colors } = useTheme();
  return (
    <View style={s.center}>
      <BrandMark size={72} color={colors.primary} />
      <ActivityIndicator color={colors.primary} />
    </View>
  );
}

function Done() {
  const s = useStyles();
  const { colors } = useTheme();
  const { t } = usePreferences();
  return (
    <View style={s.center}>
      <BrandMark size={72} color={colors.primary} />
      <Title style={s.centerText}>✓ {t('sign.done')}</Title>
    </View>
  );
}

function AppHeader({ request, title, more = 0 }: { request: PendingRequest; title: string; more?: number }) {
  const s = useStyles();
  const { t } = usePreferences();
  return (
    <View style={s.appHeader}>
      <AppIcon appKey={request.appKey} name={request.appName} size={64} />
      <Title style={s.appTitle}>{title}</Title>
      {request.web ? (
        <Badge label={t('sign.web')} />
      ) : request.bunker ? (
        <Badge label={t('app.nip46')} />
      ) : (
        <Dim style={s.pkg}>{request.appKey}</Dim>
      )}
      {more > 0 ? <Dim style={s.pkg}>{t('sign.more', { n: more })}</Dim> : null}
    </View>
  );
}

/* ------------------------------------------------------------------ */

function NoAccount({ requests }: { requests: PendingRequest[] }) {
  const { t } = usePreferences();
  const s = useStyles();
  const { colors } = useTheme();
  return (
    <Screen
      scroll={false}
      footer={
        <>
          <Button
            label={t('sign.openKinko')}
            onPress={async () => {
              await signer().reject(
                requests.map((r) => r.id),
                {},
              );
              Linking.openURL('kinko://').catch(() => {});
            }}
          />
          <Button
            label={t('sign.reject')}
            variant="danger"
            onPress={() =>
              signer().reject(
                requests.map((r) => r.id),
                {},
              )
            }
          />
        </>
      }>
      <View style={s.center}>
        <BrandMark size={96} color={colors.primary} />
        <Title style={s.centerText}>{t('sign.noAccount')}</Title>
        <Dim style={s.centerText}>{t('sign.noAccountText')}</Dim>
      </View>
    </Screen>
  );
}

/* ------------------------------------------------------------------ */

function Connect({ request, accounts, more }: { request: PendingRequest; accounts: Account[]; more: number }) {
  const { t } = usePreferences();
  const s = useStyles();
  const guard = useGuard();
  const [account, setAccount] = useState(request.account ?? accounts[0].pubkey);
  const [chosenPolicy, setPolicy] = useState<Policy | null>(null);
  // Connected before: keep that account's policy unless the user changes it here.
  const policy = chosenPolicy ?? request.policies?.[account] ?? 'basic';
  const [granted, setGranted] = useState(() => new Set(request.permissions.map((_, i) => i)));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const connect = async () => {
    if (!(await guard())) return;
    setBusy(true);
    try {
      const errors = await signer().approve([request.id], {
        account,
        policy,
        grants: request.permissions.filter((_, i) => granted.has(i)),
      });
      if (errors.length) setError(errors.join('\n'));
    } catch (e) {
      setError(errorText(e));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Screen
      footer={
        <>
          <ErrorText>{error}</ErrorText>
          <Button label={t('sign.connect')} onPress={connect} loading={busy} />
          <Button label={t('sign.reject')} variant="danger" onPress={() => signer().reject([request.id], {})} />
        </>
      }>
      <AppHeader request={request} title={t('sign.connectTitle', { app: request.appName })} more={more} />
      <Dim style={s.centerText}>{t('sign.connectText')}</Dim>
      {request.web ? <Dim style={s.centerText}>{t('sign.webHint')}</Dim> : null}
      {request.accountUnknown ? <ErrorText>{t('sign.unknownAccount')}</ErrorText> : null}

      {accounts.length > 1 ? (
        <Card label={t('sign.account')}>
          <Chips options={accounts.map((a) => ({ value: a.pubkey, label: a.name }))} value={account} onChange={setAccount} />
          <Dim>{shortKey(accounts.find((a) => a.pubkey === account)?.npub ?? '', 14, 8)}</Dim>
        </Card>
      ) : null}

      <Card label={t('app.policy')}>
        <Segmented<Policy>
          options={[
            { value: 'basic', label: t('policy.basic') },
            { value: 'manual', label: t('policy.manual') },
          ]}
          value={policy}
          onChange={setPolicy}
        />
        <Dim>{policy === 'basic' ? t('policy.basicText') : t('policy.manualText')}</Dim>
      </Card>

      {request.permissions.length > 0 ? (
        <Card label={t('sign.permissionsAsked')}>
          {request.permissions.map((p, i) => (
            <ToggleRow
              key={`${p.type}:${p.kind}`}
              title={requestLabel(t, p.type, p.kind)}
              value={granted.has(i)}
              onChange={(on) =>
                setGranted((g) => {
                  const next = new Set(g);
                  if (on) next.add(i);
                  else next.delete(i);
                  return next;
                })
              }
            />
          ))}
        </Card>
      ) : null}
    </Screen>
  );
}

/* ------------------------------------------------------------------ */

function RememberPicker({ value, onChange }: { value: RememberChoice; onChange: (v: RememberChoice) => void }) {
  const { t } = usePreferences();
  return (
    <Card label={t('sign.remember')}>
      <Chips<RememberChoice>
        options={[
          { value: 'once', label: t('sign.rememberOnce') },
          ...REMEMBER_FOR.map((ms) => ({ value: String(ms), label: durationLabel(t, ms) })),
          { value: 'always', label: t('sign.rememberAlways') },
        ]}
        value={value}
        onChange={onChange}
      />
    </Card>
  );
}

function Single({ request, accounts, more }: { request: PendingRequest; accounts: Account[]; more: number }) {
  const { t } = usePreferences();
  const guard = useGuard();
  const [remember, setRemember] = useState<RememberChoice>('once');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const account = accounts.find((a) => a.pubkey === request.account);

  const approve = async () => {
    if (!(await guard())) return;
    setBusy(true);
    try {
      const errors = await signer().approve([request.id], rememberOptions(remember));
      if (errors.length) setError(errors.join('\n'));
    } catch (e) {
      setError(errorText(e));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Screen
      footer={
        <>
          <ErrorText>{error}</ErrorText>
          <Button label={t('sign.approve')} onPress={approve} loading={busy} disabled={!account} />
          <Button label={t('sign.reject')} variant="danger" onPress={() => signer().reject([request.id], rememberOptions(remember))} />
        </>
      }>
      <AppHeader request={request} title={t('sign.wants', { app: request.appName })} more={more} />
      {request.accountUnknown ? <ErrorText>{t('sign.unknownAccount')}</ErrorText> : null}
      <RequestCard request={request} account={account} expanded />
      <RememberPicker value={remember} onChange={setRemember} />
    </Screen>
  );
}

function Batch({ requests, accounts, more }: { requests: PendingRequest[]; accounts: Account[]; more: number }) {
  const { t } = usePreferences();
  const guard = useGuard();
  const [remember, setRemember] = useState<RememberChoice>('once');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const ids = requests.map((r) => r.id);

  const run = async (fn: () => Promise<string[] | void>) => {
    setBusy(true);
    try {
      const errors = await fn();
      if (errors && errors.length) setError(errors.join('\n'));
    } catch (e) {
      setError(errorText(e));
    } finally {
      setBusy(false);
    }
  };

  const approve = async (which: string[]) => {
    if (!(await guard())) return;
    await run(() => signer().approve(which, rememberOptions(remember)));
  };

  return (
    <Screen
      footer={
        <>
          <ErrorText>{error}</ErrorText>
          <Button label={t('sign.approveAll', { n: requests.length })} onPress={() => approve(ids)} loading={busy} />
          <Button label={t('sign.rejectAll')} variant="danger" onPress={() => run(() => signer().reject(ids, rememberOptions(remember)))} />
        </>
      }>
      <AppHeader request={requests[0]} title={t('sign.requests', { app: requests[0].appName, n: requests.length })} more={more} />
      {requests.map((r) => (
        <RequestCard
          key={r.id}
          request={r}
          account={accounts.find((a) => a.pubkey === r.account)}
          actions={
            <View style={{ flexDirection: 'row', gap: space.sm }}>
              <Button
                label={t('sign.reject')}
                variant="danger"
                style={{ flex: 1 }}
                onPress={() => run(() => signer().reject([r.id], rememberOptions(remember)))}
              />
              <Button label={t('sign.approve')} variant="secondary" style={{ flex: 1 }} onPress={() => approve([r.id])} />
            </View>
          }
        />
      ))}
      <RememberPicker value={remember} onChange={setRemember} />
    </Screen>
  );
}

/* ------------------------------------------------------------------ */

/** Daily budgets offered when approving a payment (sats). */
const PAY_BUDGETS = [1_000, 5_000, 21_000, 100_000];

function Pay({ request, more }: { request: PendingRequest; more: number }) {
  const { t, lang } = usePreferences();
  const s = useStyles();
  const { colors } = useTheme();
  const guard = useGuard();
  const [budget, setBudget] = useState('0');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const p = request.payment;
  const sats = (n: number) => n.toLocaleString(lang);
  const now = useNow(!!p?.expiresAt, 5000);
  const expired = !!p?.expiresAt && p.expiresAt < now;
  const payable = !!p && p.valid && p.sats > 0 && !!p.wallet && !expired;

  const pay = async () => {
    if (!(await guard())) return;
    setBusy(true);
    setError(null);
    try {
      const errors = await signer().approve([request.id], { budget: Number(budget) });
      if (errors.length) setError(errors.join('\n'));
    } catch (e) {
      setError(errorText(e));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Screen
      footer={
        <>
          <ErrorText>{error}</ErrorText>
          <Button label={t('pay.pay', { n: sats(p?.sats ?? 0) })} onPress={pay} loading={busy} disabled={!payable} />
          <Button label={t('sign.reject')} variant="danger" onPress={() => signer().reject([request.id], {})} disabled={busy} />
        </>
      }>
      <AppHeader request={request} title={t('pay.title', { app: request.appName })} more={more} />
      {p && p.valid ? <Title style={s.amount}>{t('wallets.sats', { n: sats(p.sats) })}</Title> : null}
      {!p || !p.valid ? <ErrorText>{t('pay.invalid')}</ErrorText> : null}
      {expired ? <ErrorText>{t('pay.expired')}</ErrorText> : null}
      {p && !p.wallet ? <ErrorText>{t('pay.noWallet')}</ErrorText> : null}
      {p && p.valid ? (
        <Card>
          {p.description ? (
            <View style={s.content}>
              <Label>{t('pay.description')}</Label>
              <Txt selectable>{p.description}</Txt>
            </View>
          ) : null}
          {!p.fixedAmount ? <Txt style={{ color: colors.warning }}>{t('pay.noAmount')}</Txt> : null}
          {p.network && p.network !== 'bc' ? <Txt style={{ color: colors.warning }}>{t('pay.testnet', { network: p.network })}</Txt> : null}
          {p.wallet ? <Dim>{t('pay.wallet', { wallet: p.wallet })}</Dim> : null}
          {p.expiresAt ? <Dim>{t('pay.expires', { time: dateTime(p.expiresAt, lang) })}</Dim> : null}
          {p.spentToday > 0 ? <Dim>{t('pay.spentToday', { n: sats(p.spentToday) })}</Dim> : null}
        </Card>
      ) : null}
      {payable && p.fixedAmount ? (
        <Card label={t('pay.remember')}>
          <Chips<string>
            options={[
              { value: '0', label: t('pay.once') },
              ...PAY_BUDGETS.filter((n) => n >= p.sats).map((n) => ({ value: String(n), label: t('pay.upTo', { n: sats(n) }) })),
            ]}
            value={budget}
            onChange={setBudget}
          />
        </Card>
      ) : null}
    </Screen>
  );
}

/* ------------------------------------------------------------------ */

function RequestCard({
  request,
  account,
  expanded = false,
  actions,
}: {
  request: PendingRequest;
  account?: Account;
  expanded?: boolean;
  actions?: React.ReactNode;
}) {
  const { t } = usePreferences();
  const s = useStyles();
  const { colors } = useTheme();
  const [open, setOpen] = useState(expanded);

  const event = useMemo(() => {
    if (request.type !== 'sign_event') return null;
    try {
      return JSON.parse(request.content) as { kind: number; content?: string; tags?: string[][] };
    } catch {
      return null;
    }
  }, [request]);

  const other = request.pubkey ? shortKey(signer().npub(request.pubkey), 12, 6) : null;
  const plain = request.type === 'nip04_encrypt' || request.type === 'nip44_encrypt';
  const encrypted = request.type === 'nip04_decrypt' || request.type === 'nip44_decrypt' || request.type === 'decrypt_zap_event';
  const text = event ? (event.content ?? '') : plain ? request.content : '';
  const long = text.length > 280;
  const sensitive = event && SENSITIVE_KINDS.has(event.kind);
  const gate = event ? gateRequest(event) : null;

  return (
    <Card>
      <Row
        title={requestLabel(t, request.type, request.kind)}
        subtitle={[account ? account.name : null, other ? t('sign.with', { key: other }) : null].filter(Boolean).join(' · ') || undefined}
        right={event ? <Badge label={kindName(t, event.kind)} color={sensitive ? colors.warning : colors.primary} /> : undefined}
      />
      {sensitive ? <Txt style={{ color: colors.warning }}>{t('sign.dangerous')}</Txt> : null}
      {gate ? (
        <View style={s.content}>
          <Txt style={s.gateTitle}>{gate.action === 'ssh' ? t('gate.ssh') : t('gate.web')}</Txt>
          {gate.rows.map(([key, value]) => (
            <View key={key} style={s.gateRow}>
              <Label style={s.gateLabel}>{t(key)}</Label>
              <Txt selectable style={s.gateValue}>
                {value}
              </Txt>
            </View>
          ))}
        </View>
      ) : text ? (
        <View style={s.content}>
          <Label>{t('sign.content')}</Label>
          <Txt selectable numberOfLines={open ? undefined : 6}>
            {open || !long ? text : `${text.slice(0, 280)}…`}
          </Txt>
          {long ? (
            <Txt style={s.more} onPress={() => setOpen((o) => !o)}>
              {open ? t('sign.showLess') : t('sign.showMore')}
            </Txt>
          ) : null}
        </View>
      ) : null}
      {encrypted ? <Dim>{t('sign.encryptedContent')}</Dim> : null}
      {event?.tags?.length ? <Dim>{t('sign.tags', { n: event.tags.length })}</Dim> : null}
      {actions}
    </Card>
  );
}

/** A Kinko Gate approval (kind 21027): what is logged in to, from where. */
function gateRequest(event: { kind: number; tags?: string[][] }): { action: string; rows: [StringKey, string][] } | null {
  if (event.kind !== 21027 || !event.tags) return null;
  const tag = (name: string) => event.tags?.find((x) => x[0] === name)?.[1] ?? '';
  if (!tag('gate')) return null;
  const action = tag('action');
  const rows: [StringKey, string][] = [];
  if (action === 'ssh') {
    rows.push(['gate.machine', tag('machine') || tag('target')], ['gate.login', tag('login')], ['gate.key', tag('key')]);
  } else {
    rows.push(['gate.service', tag('service')], ['gate.address', tag('target')], ['gate.machine', tag('machine')]);
  }
  rows.push(['gate.from', tag('from')]);
  return { action, rows: rows.filter(([, v]) => v) };
}

const useStyles = makeStyles((c) =>
  StyleSheet.create({
    gateTitle: { fontFamily: fonts.bold },
    gateRow: { flexDirection: 'row', gap: space.sm, alignItems: 'baseline' },
    gateLabel: { width: 96 },
    gateValue: { flex: 1, wordWrap: 'break-word' },
    center: { flex: 1, alignItems: 'center', justifyContent: 'center', gap: space.md, padding: space.lg, backgroundColor: c.bg },
    centerText: { textAlign: 'center' },
    appHeader: { alignItems: 'center', gap: space.sm, paddingTop: space.lg },
    appTitle: { textAlign: 'center', fontSize: 24, lineHeight: 30 },
    pkg: { fontSize: 12 },
    content: { backgroundColor: c.raised, borderRadius: 16, padding: space.md, gap: space.xs },
    more: { color: c.primary, fontFamily: fonts.bold },
    amount: { textAlign: 'center', fontSize: 40, lineHeight: 48 },
  }),
);
