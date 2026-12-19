import { type EventSubscription, NativeModule, requireOptionalNativeModule } from 'expo';

export type SignType =
  | 'get_public_key'
  | 'sign_event'
  | 'nip04_encrypt'
  | 'nip04_decrypt'
  | 'nip44_encrypt'
  | 'nip44_decrypt'
  | 'decrypt_zap_event'
  /** Kinko extension: pay a BOLT11 invoice from the user's own wallet (NWC, NIP-47). */
  | 'pay_invoice';

/** hasMnemonic: the key came from NIP-06 recovery words (m/44'/1237'/0'/0/0), which Kinko keeps. */
export type Account = { pubkey: string; npub: string; name: string; createdAt: number; hasMnemonic: boolean };

export type Policy = 'basic' | 'manual';

export type ConnectedApp = {
  id: string;
  /** Package name, or "web:<host>". */
  key: string;
  pubkey: string;
  name: string;
  policy: Policy;
  createdAt: number;
  lastUsed: number;
  web: boolean;
  /** Connected over NIP-46 (bunker). */
  nip46: boolean;
  relays: string[];
};

/** kind -1 = every kind / not applicable; until 0 = forever. */
/**
 * scope "" = the whole kind; otherwise one target (a Kinko Gate service or SSH
 * login), and label says which ("Grafana · monitor01", "SSH raider@mgmt01").
 */
export type Permission = { type: SignType; kind: number; allow: boolean; until: number; scope: string; label: string };

/** A remembered choice that runs out (an hour, a day): an active session. */
export type ActiveSession = Permission & { appId: string };

export type LogResult = 'approved' | 'rejected' | 'auto' | 'auto_rejected' | 'error';
export type LogEntry = { time: number; appId: string; type: SignType; kind: number; result: LogResult; detail: string };

export type PendingRequest = {
  id: string;
  type: SignType;
  kind: number;
  content: string;
  pubkey: string | null;
  appKey: string;
  appName: string;
  web: boolean;
  /** A NIP-46 request (the answer goes back over relays). */
  bunker: boolean;
  /** Account that will sign, or null (then the user picks one when connecting). */
  account: string | null;
  /** The client asked for an account that is not in Kinko. */
  accountUnknown: boolean;
  connected: boolean;
  /** get_public_key: the policy of each account this app is connected with already. */
  policies?: Record<string, Policy>;
  permissions: { type: SignType; kind: number }[];
  receivedAt: number;
  /** pay_invoice only. */
  payment: PaymentInfo | null;
};

export type PaymentInfo = {
  /** The content is a Lightning invoice Kinko could read. */
  valid: boolean;
  sats: number;
  /** The invoice names the amount (else the app chose it). */
  fixedAmount: boolean;
  description: string | null;
  expiresAt: number | null;
  network: string | null;
  /** Name of the wallet that will pay, or null if there is none. */
  wallet: string | null;
  spentToday: number;
  budget: { perPayment: number; perDay: number } | null;
};

/** A Nostr Wallet Connect link to one of the user's own wallets (the secret stays native). */
export type Wallet = {
  id: string;
  name: string;
  pubkey: string;
  relays: string[];
  lud16: string | null;
  nip44: boolean;
  /** From the wallet's info event; empty if it was not reachable when added. */
  methods: string[];
  canPay: boolean;
  createdAt: number;
};

/** Sats; perDay 0 = no budget (every payment asks). */
export type Budget = { perPayment: number; perDay: number; spentToday: number };

export type Remember = 'once' | 'always' | 'until';

export type ApproveOptions = {
  account?: string;
  policy?: Policy;
  remember?: Remember;
  until?: number;
  grants?: { type: SignType; kind: number }[];
  /** pay_invoice: from now on pay up to this many sats a day without asking. */
  budget?: number;
};

export type RelayStatus = { url: string; connected: boolean; latency: number; sent: number; errors: number };

export type BunkerInvite = { secret: string; pubkey: string; name: string; createdAt: number; uri: string };

export type BunkerState = {
  enabled: boolean;
  running: boolean;
  killSwitch: boolean;
  /** Relay connections go through Orbot (Tor). */
  tor: boolean;
  relays: string[];
  defaultRelays: string[];
  status: RelayStatus[];
  invites: BunkerInvite[];
};

export type NostrConnectInfo = {
  client: string;
  relays: string[];
  name: string | null;
  url: string | null;
  hasSecret: boolean;
  /** The app was connected before (same client key or same name): reuse that account. */
  previous: { account: string; policy: Policy; name: string } | null;
  permissions: { type: SignType; kind: number }[];
};

type Events = { onPendingChanged: () => void; onBunkerChanged: () => void };

declare class KinkoSignerModule extends NativeModule<Events> {
  getAccounts(): Promise<Account[]>;
  /** NIP-06: 24 new words → seed → m/44'/1237'/0'/0/0. */
  createAccount(name: string): Promise<Account>;
  /** nsec, hex or recovery words (12–24, NIP-06). */
  importAccount(secret: string, name: string): Promise<Account>;
  renameAccount(pubkey: string, name: string): Promise<void>;
  makeDefaultAccount(pubkey: string): Promise<void>;
  deleteAccount(pubkey: string): Promise<void>;
  exportNsec(pubkey: string): Promise<string>;
  /** The recovery words, or null for a key imported without them. */
  exportMnemonic(pubkey: string): Promise<string | null>;
  isValidSecret(secret: string): boolean;
  /** The text is words (valid or not), not a key. */
  isMnemonic(text: string): boolean;
  npub(pubkey: string): string;

  getApps(): Promise<ConnectedApp[]>;
  getApp(id: string): Promise<ConnectedApp | null>;
  updateApp(id: string, name: string | null, policy: Policy | null): Promise<void>;
  deleteApp(id: string): Promise<void>;
  /** Disconnects every app (bunker clients too); returns how many. */
  deleteAllApps(): Promise<number>;
  getActiveSessions(): Promise<ActiveSession[]>;
  getPermissions(appId: string): Promise<Permission[]>;
  setPermission(appId: string, type: SignType, kind: number, allow: boolean, until: number, scope: string): Promise<void>;
  deletePermission(appId: string, type: SignType, kind: number, scope: string): Promise<void>;
  getLog(appId: string | null, limit: number): Promise<LogEntry[]>;
  clearLog(appId: string | null): Promise<void>;
  basicKinds(): number[];
  getAppInfo(pkg: string): Promise<{ label: string; icon: string } | null>;

  getBunker(): Promise<BunkerState>;
  setBunkerEnabled(on: boolean): Promise<void>;
  setBunkerRelays(relays: string[]): Promise<void>;
  createBunker(account: string, name: string, policy: Policy): Promise<string>;
  deleteBunkerInvite(secret: string): Promise<void>;
  parseNostrConnect(uri: string): Promise<NostrConnectInfo>;
  pairNostrConnect(uri: string, account: string, policy: Policy, grants: { type: SignType; kind: number }[]): Promise<string>;
  setKillSwitch(on: boolean): Promise<void>;
  reconnectBunker(): Promise<void>;
  isIgnoringBatteryOptimizations(): boolean;
  requestIgnoreBatteryOptimizations(): void;

  exportNcryptsec(pubkey: string, password: string): Promise<string>;
  importNcryptsec(ncryptsec: string, password: string, name: string): Promise<Account>;
  isNcryptsec(text: string): boolean;

  /** Backup file in the cache; with a password it also holds the keys (NIP-49). */
  writeAppBackup(password: string | null): Promise<string>;
  /** System "save as" dialog; false when the user cancelled. */
  saveAppBackup(password: string | null): Promise<boolean>;
  inspectBackup(uri: string): Promise<{ keys: number; newKeys: number; apps: number }>;
  /** Keys first (password needed if the file has keys), then the apps. */
  restoreAppBackup(uri: string, password: string | null): Promise<{ keys: number; apps: number }>;

  getTor(): boolean;
  setTor(on: boolean): Promise<void>;
  isOrbotInstalled(): boolean;
  openOrbot(): Promise<void>;
  getAuthWhitelist(): string[];
  setAuthWhitelist(relays: string[]): Promise<string[]>;
  relayHost(text: string): string | null;
  hashPin(pin: string, saltHex: string): Promise<string>;

  /** The first wallet pays. */
  getWallets(): Promise<Wallet[]>;
  isNwcUri(text: string): boolean;
  addWallet(uri: string, name: string): Promise<Wallet>;
  refreshWallet(id: string): Promise<Wallet>;
  renameWallet(id: string, name: string): Promise<void>;
  deleteWallet(id: string): Promise<void>;
  makeDefaultWallet(id: string): Promise<void>;
  /** Sats, asked from the wallet. */
  getWalletBalance(id: string): Promise<number>;
  getBudget(appId: string): Promise<Budget>;
  setBudget(appId: string, perPayment: number, perDay: number): Promise<void>;

  getPending(): Promise<PendingRequest[]>;
  /** Opens the approval screen with the waiting NIP-46 requests. */
  openPending(): Promise<void>;
  approve(ids: string[], options: ApproveOptions): Promise<string[]>;
  reject(ids: string[], options: { remember?: Remember; until?: number }): Promise<void>;
}

const native =
  requireOptionalNativeModule<KinkoSignerModule>('KinkoSigner') ??
  // Web screenshots only: sample data, no keys (see demo.ts).
  (process.env.EXPO_PUBLIC_KINKO_DEMO === '1' ? (require('./demo').demoSigner as KinkoSignerModule) : null);

/** The native signer. Throws where it is missing (web, Expo Go). */
export function signer(): KinkoSignerModule {
  if (!native) throw new Error('Kinko needs its Android build (native signer missing).');
  return native;
}

export function onPendingChanged(listener: () => void): EventSubscription | null {
  return native?.addListener('onPendingChanged', listener) ?? null;
}

export function onBunkerChanged(listener: () => void): EventSubscription | null {
  return native?.addListener('onBunkerChanged', listener) ?? null;
}
