import * as Clipboard from 'expo-clipboard';
import { Redirect, router, useLocalSearchParams } from 'expo-router';
import { useEffect, useState } from 'react';
import { BackHandler } from 'react-native';

import { Button, Card, Chips, Dim, ErrorText, Header, Input, Screen, Segmented, Title, ToggleRow } from '@/components/ui';
import { errorText, useLoad } from '@/lib/data';
import { requestLabel } from '@/lib/format';
import { ensureNotifications } from '@/lib/permissions';
import { authenticate } from '@/lib/auth';
import { usePreferences } from '@/lib/preferences';
import { awaitScan } from '@/lib/scan';
import { type NostrConnectInfo, type Policy, signer } from '@signer';

export default function NostrConnect() {
  const { lockApprovals, t } = usePreferences();
  // Opened from a nostrconnect:// link (e.g. a website's "log in with a signer app").
  const params = useLocalSearchParams<{ uri?: string; from?: string }>();
  const fromLink = params.from === 'link';
  const { data: accounts } = useLoad(() => signer().getAccounts());
  const [uri, setUri] = useState('');
  const [info, setInfo] = useState<NostrConnectInfo | null>(null);
  const [account, setAccount] = useState<string | null>(null);
  const [policy, setPolicy] = useState<Policy>('basic');
  const [granted, setGranted] = useState<Set<number>>(new Set());
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const show = (value: string, parsed: NostrConnectInfo) => {
    setUri(value);
    setInfo(parsed);
    setGranted(new Set(parsed.permissions.map((_, i) => i)));
    // Connected before (e.g. logged out on the website and in again): same account, same policy.
    if (parsed.previous) {
      setAccount(parsed.previous.account);
      setPolicy(parsed.previous.policy);
    }
  };

  const check = async (value: string) => {
    setError(null);
    try {
      show(value.trim(), await signer().parseNostrConnect(value.trim()));
    } catch {
      setError(t('nc.invalid'));
    }
  };

  useEffect(() => {
    if (!params.uri) return;
    const value = params.uri.trim();
    signer()
      .parseNostrConnect(value)
      .then((parsed) => show(value, parsed))
      .catch(() => {
        setUri(value);
        setError(t('nc.invalid'));
      });
  }, [params.uri, t]);

  if (!accounts) return null;
  if (accounts.length === 0) return <Redirect href="/welcome" />;
  const chosen = (account && accounts.some((a) => a.pubkey === account) ? account : null) ?? accounts[0]?.pubkey;
  const previousName = info?.previous ? accounts.find((a) => a.pubkey === info.previous?.account)?.name : undefined;

  if (info) {
    const name = info.name || (info.url ? info.url.replace(/^https?:\/\//, '') : 'NIP-46');
    const pair = async () => {
      if (!chosen) return;
      setError(null);
      // "Approvals with fingerprint" also covers connecting an app.
      if (lockApprovals && !(await authenticate(t('sign.unlock')))) return;
      setBusy(true);
      try {
        await ensureNotifications();
        const id = await signer().pairNostrConnect(uri, chosen, policy, info.permissions.filter((_, i) => granted.has(i)));
        if (fromLink) {
          // Back to the browser or app that opened the link; it is waiting for the answer.
          router.replace('/');
          BackHandler.exitApp();
          return;
        }
        router.replace({ pathname: '/app/[id]', params: { id } });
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
            <Button label={t('sign.connect')} onPress={pair} loading={busy} disabled={!chosen} />
            <Button
              label={t('sign.reject')}
              variant="danger"
              onPress={() => {
                if (fromLink) {
                  router.replace('/');
                  BackHandler.exitApp();
                } else router.back();
              }}
            />
          </>
        }>
        <Header title={t('nc.title')} />
        <Title>{t('nc.wants', { app: name })}</Title>
        <Dim>{previousName ? t('nc.again', { account: previousName }) : t('sign.connectText')}</Dim>
        <Dim>{t('nc.relays', { relays: info.relays.map((r) => r.replace(/^wss?:\/\//, '')).join(', ') })}</Dim>
        {accounts.length > 1 ? (
          <Card label={t('sign.account')}>
            <Chips options={accounts.map((a) => ({ value: a.pubkey, label: a.name }))} value={chosen ?? ''} onChange={setAccount} />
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
        {info.permissions.length > 0 ? (
          <Card label={t('sign.permissionsAsked')}>
            {info.permissions.map((p, i) => (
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

  return (
    <Screen footer={<Button label={t('nc.check')} onPress={() => check(uri)} disabled={!uri.trim()} />}>
      <Header title={t('nc.title')} />
      <Dim>{t('bunker.nostrconnectText')}</Dim>
      <Card>
        <Input value={uri} onChangeText={setUri} placeholder={t('nc.placeholder')} multiline />
        <Button label={t('common.paste')} variant="ghost" onPress={async () => setUri((await Clipboard.getStringAsync()).trim())} />
        <Button
          label={t('nc.scan')}
          variant="secondary"
          onPress={() => {
            awaitScan((data) => check(data));
            router.push('/scan');
          }}
        />
        <ErrorText>{error}</ErrorText>
      </Card>
    </Screen>
  );
}
