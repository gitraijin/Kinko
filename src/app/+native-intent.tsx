/**
 * Rewrites links from other apps before routing: a nostrconnect:// link (NIP-46
 * "log in with a signer app" on websites like RaijinNews) opens the pairing
 * screen with the link filled in; a nostr+walletconnect:// link opens Wallets.
 */
export function redirectSystemPath({ path }: { path: string; initial: boolean }): string {
  try {
    if (path.startsWith('nostrconnect://')) return `/nostrconnect?from=link&uri=${encodeURIComponent(path)}`;
    // A wallet's NWC link (NIP-47): add it under Wallets.
    if (/^nostr\+?walletconnect:\/\//i.test(path)) return `/wallets?add=${encodeURIComponent(path)}`;
  } catch {
    // fall through
  }
  return path;
}
