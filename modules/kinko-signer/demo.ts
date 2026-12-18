/**
 * A pretend signer with sample data, for screenshots of the web build only
 * (`EXPO_PUBLIC_KINKO_DEMO=1 npx expo start --web`). It holds no keys and signs
 * nothing. The Android app always uses the native module and never loads this.
 */
import ExpoSecureStore from 'expo-secure-store/build/ExpoSecureStore';

import type { Account, ActiveSession, BunkerState, ConnectedApp, LogEntry, PendingRequest, Permission } from './index';

// SecureStore has no web version: keep settings (theme, language) in localStorage.
const store = ExpoSecureStore as Record<string, unknown>;
store.getValueWithKeyAsync = async (key: string) => localStorage.getItem(key);
store.setValueWithKeyAsync = async (value: string, key: string) => localStorage.setItem(key, value);
store.deleteValueWithKeyAsync = async (key: string) => localStorage.removeItem(key);

const now = Date.now();
const min = 60_000;

const accounts: Account[] = [
  {
    pubkey: '7351be71aa395540718df71878a0da7fbc75d25df0710ea07fa8c37e1b553bbb',
    npub: 'npub1wdgmuud28925quvd7uv83gx60778t5ja7pcsagrl4rphux648wass563df',
    name: 'Main',
    createdAt: now - 30 * 24 * 60 * min,
    hasMnemonic: true,
  },
  {
    pubkey: '3d293ec7fd4262d975827338d0c1a2c459b607f140a40a93ec27c819affbe3b1',
    npub: 'npub1855na3lagf3djavzwvudpsdzc3vmvpl3gzjq4ylvylypntlmuwcshzrju3',
    name: 'Zaps',
    createdAt: now - 9 * 24 * 60 * min,
    hasMnemonic: false,
  },
];
const main = accounts[0].pubkey;

function app(id: string, key: string, name: string, policy: 'basic' | 'manual', lastUsed: number, relays: string[] = []): ConnectedApp {
  return {
    id,
    key,
    pubkey: main,
    name,
    policy,
    createdAt: now - 20 * 24 * 60 * min,
    lastUsed: now - lastUsed * min,
    web: key.startsWith('web:'),
    nip46: key.startsWith('nip46:'),
    relays,
  };
}

const relays = ['wss://relay.raijinhub.com', 'wss://relay.primal.net', 'wss://relay.damus.io'];
const apps: ConnectedApp[] = [
  app('a1', 'com.vitorpamplona.amethyst', 'Amethyst', 'basic', 2),
  app('a2', 'nip46:fujin-desktop', 'Fujin Air Desktop', 'basic', 5, relays),
  app('a3', 'com.raijin.fujin', 'Fujin Air', 'basic', 41),
  app('a4', 'nip46:raijinnews', 'RaijinNews', 'manual', 180, relays.slice(0, 1)),
  app('a5', 'com.oxchat.nostr', '0xchat', 'manual', 60 * 26),
  app('a6', 'nip46:kinko-gate-1', 'Kinko Gate - RaijinHub', 'manual', 8, relays.slice(0, 1)),
  { ...app('a7', 'nip46:kinko-gate-2', 'Kinko Gate - RaijinHub', 'manual', 60 * 3, relays.slice(0, 1)), pubkey: accounts[1].pubkey },
];

const log: LogEntry[] = [
  {
    time: now - 1 * min,
    appId: 'a6',
    type: 'sign_event',
    kind: 21027,
    result: 'approved',
    detail: 'Grafana – metrics.raijinhub.dev (kaze01) – login from 100.93.55.21',
  },
  { time: now - 2 * min, appId: 'a1', type: 'sign_event', kind: 7, result: 'auto', detail: '' },
  { time: now - 3 * min, appId: 'a1', type: 'sign_event', kind: 1, result: 'auto', detail: '' },
  { time: now - 5 * min, appId: 'a2', type: 'sign_event', kind: 1, result: 'auto', detail: '' },
  { time: now - 6 * min, appId: 'a2', type: 'nip44_decrypt', kind: -1, result: 'auto', detail: '' },
  { time: now - 12 * min, appId: 'a1', type: 'sign_event', kind: 0, result: 'approved', detail: '' },
  { time: now - 41 * min, appId: 'a3', type: 'sign_event', kind: 9735, result: 'auto', detail: '' },
  { time: now - 180 * min, appId: 'a4', type: 'sign_event', kind: 3, result: 'rejected', detail: '' },
  { time: now - 181 * min, appId: 'a4', type: 'sign_event', kind: 11, result: 'approved', detail: '' },
  { time: now - 60 * 26 * min, appId: 'a5', type: 'nip04_decrypt', kind: -1, result: 'approved', detail: '' },
];

const bunker: BunkerState = {
  enabled: true,
  running: true,
  killSwitch: false,
  tor: false,
  relays,
  defaultRelays: relays,
  status: [
    { url: relays[0], connected: true, latency: 84, sent: 112, errors: 0 },
    { url: relays[1], connected: true, latency: 131, sent: 108, errors: 0 },
    { url: relays[2], connected: true, latency: 167, sent: 97, errors: 1 },
  ],
  invites: [],
};

const permissions: Permission[] = [
  { type: 'sign_event', kind: 0, allow: true, until: 0, scope: '', label: '' },
  { type: 'sign_event', kind: 3, allow: false, until: 0, scope: '', label: '' },
];

const sessions: ActiveSession[] = [
  {
    appId: 'a6',
    type: 'sign_event',
    kind: 21027,
    allow: true,
    until: now + 4 * min,
    scope: 'login:metrics.raijinhub.dev',
    label: 'Grafana · kaze01',
  },
  {
    appId: 'a6',
    type: 'sign_event',
    kind: 21027,
    allow: true,
    until: now + 4 * min,
    scope: 'ssh:kaminari01:raider',
    label: 'SSH raider@kaminari01',
  },
  { appId: 'a5', type: 'nip04_decrypt', kind: -1, allow: true, until: now + 20 * 60 * min, scope: '', label: '' },
];

/**
 * A Kinko Gate approval (kind 21027) as a pending request, for screenshots of
 * the approval screen: /sign?pending=web (a web login) or /sign?pending=ssh.
 */
function gatePending(which: 'web' | 'ssh'): PendingRequest[] {
  const tags: string[][] =
    which === 'ssh'
      ? [
          ['action', 'ssh'],
          ['target', 'raider@kaminari01'],
          ['from', '10.0.100.64'],
          ['gate', 'Kinko Gate - RaijinHub'],
          ['challenge', 'a1b2c3d4e5f60718'],
          ['machine', 'kaminari01'],
          ['login', 'raider'],
          ['key', 'SHA256:uHL8ZQe9Yk3vF0mXr6tN\n2wJp4sD1bC7gV9hK5oQr2Tu'],
        ]
      : [
          ['action', 'login'],
          ['target', 'metrics.raijinhub.dev'],
          ['from', '100.93.55.21'],
          ['gate', 'Kinko Gate - RaijinHub'],
          ['challenge', 'a1b2c3d4e5f60718'],
          ['service', 'Grafana'],
          ['machine', 'kaze01'],
        ];
  const event = {
    kind: 21027,
    created_at: Math.floor(now / 1000),
    tags,
    content:
      which === 'ssh'
        ? 'SSH raider@kaminari01 – login from 10.0.100.64 – key SHA256:uHL8ZQe9Yk3vF0mXr6tN2wJp4sD1bC7gV9hK5oQr2Tu'
        : 'Grafana – metrics.raijinhub.dev (kaze01) – login from 100.93.55.21',
  };
  return [
    {
      id: `demo-gate-${which}`,
      type: 'sign_event',
      kind: 21027,
      content: JSON.stringify(event),
      pubkey: null,
      appKey: 'nip46:kinko-gate-1',
      appName: 'Kinko Gate - RaijinHub',
      web: false,
      bunker: true,
      account: main,
      accountUnknown: false,
      connected: true,
      permissions: [],
      receivedAt: now,
      payment: null,
    },
  ];
}

const search = () => new URLSearchParams(typeof window === 'undefined' ? '' : window.location.search);

/** ?scene=fresh: no account yet (the welcome screen) until "Create a key" is pressed. */
let fresh = search().get('scene') === 'fresh';

/** ?scene=guide: one account, only the three apps of the website's login guide, no sessions. */
if (search().get('scene') === 'guide') {
  accounts.splice(1);
  const keep = ['a2', 'a3', 'a4'];
  apps.splice(0, apps.length, ...apps.filter((a) => keep.includes(a.id)).map((a) => ({ ...a, policy: 'basic' as const })));
  sessions.splice(0);
}

/**
 * A NIP-55 login from Fujin Air on the same phone (get_public_key), for
 * screenshots of the connect screen: /sign?pending=fujin.
 */
function fujinConnect(): PendingRequest[] {
  return [
    {
      id: 'demo-connect-fujin',
      type: 'get_public_key',
      kind: -1,
      content: '',
      pubkey: null,
      appKey: 'com.raijin.fujin',
      appName: 'Fujin Air',
      web: false,
      bunker: false,
      account: null,
      accountUnknown: false,
      connected: false,
      permissions: [
        { type: 'sign_event', kind: 1 },
        { type: 'sign_event', kind: 7 },
        { type: 'nip44_decrypt', kind: -1 },
        { type: 'nip44_encrypt', kind: -1 },
      ],
      receivedAt: now,
      payment: null,
    },
  ];
}

/** Reads a nostrconnect:// link like the native parser (no secret check, nothing is sent). */
function parseNostrConnect(uri: string) {
  const url = new URL(uri.trim().replace(/^nostrconnect:\/\//, 'https://x/'));
  const q = url.searchParams;
  return {
    client: url.pathname.slice(1),
    relays: q.getAll('relay'),
    name: q.get('name'),
    url: q.get('url'),
    hasSecret: q.has('secret'),
    previous: null,
    permissions: (q.get('perms') ?? '')
      .split(',')
      .filter(Boolean)
      .map((p) => {
        const [type, kind] = p.split(':');
        return { type, kind: kind ? Number(kind) : -1 };
      }),
  };
}

const impl: Record<string, (...args: never[]) => unknown> = {
  getAccounts: async () => (fresh ? [] : accounts),
  createAccount: async () => {
    fresh = false;
    return accounts[0];
  },
  parseNostrConnect: async (uri: string) => parseNostrConnect(uri),
  getApps: async () => apps,
  getApp: async (id: string) => apps.find((a) => a.id === id) ?? null,
  getPermissions: async (appId: string) => [...permissions, ...sessions.filter((x) => x.appId === appId)],
  getActiveSessions: async () => sessions,
  deleteAllApps: async () => apps.splice(0).length,
  getLog: async (appId: string | null, limit: number) => log.filter((e) => !appId || e.appId === appId).slice(0, limit),
  basicKinds: () => [1, 4, 5, 6, 7, 9, 11, 14, 16, 1111, 9734, 9735, 22242, 24133, 30023],
  getAppInfo: async () => null,
  getBunker: async () => bunker,
  getPending: async () => {
    if (typeof window === 'undefined') return [];
    const which = search().get('pending');
    if (which === 'fujin') return fujinConnect();
    return which === 'web' || which === 'ssh' ? gatePending(which) : [];
  },
  getWallets: async () => [
    {
      id: 'w1',
      name: 'Alby Hub',
      pubkey: '69effe7b49a6dd5cf525bd0905917a5005ffe480b58eeb8e861418cf3ae760d9',
      relays: ['wss://relay.getalby.com/v1'],
      lud16: 'main@getalby.com',
      nip44: true,
      methods: ['pay_invoice', 'get_balance', 'get_info'],
      canPay: true,
      createdAt: now - 3 * 24 * 60 * min,
    },
  ],
  getWalletBalance: async () => 48_213,
  isNwcUri: (text: string) => text.startsWith('nostr+walletconnect://'),
  getBudget: async (appId: string) => (appId === 'a1' ? { perPayment: 1000, perDay: 5000, spentToday: 1263 } : { perPayment: 0, perDay: 0, spentToday: 0 }),
  isValidSecret: () => false,
  isMnemonic: () => false,
  exportMnemonic: async () => null,
  isNcryptsec: () => false,
  npub: (pubkey: string) => accounts.find((a) => a.pubkey === pubkey)?.npub ?? pubkey,
  isIgnoringBatteryOptimizations: () => true,
  getTor: () => false,
  isOrbotInstalled: () => true,
  getAuthWhitelist: () => ['relay.raijinhub.com'],
  relayHost: (text: string) => text.replace(/^wss?:\/\//, '').replace(/\/.*$/, '') || null,
  addListener: () => ({ remove() {} }),
};

/** Everything not listed above does nothing. */
export const demoSigner = new Proxy(impl, {
  get: (target, name: string) => target[name] ?? (async () => null),
}) as unknown;
