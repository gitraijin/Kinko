/**
 * Rewrites links from other apps before routing: a nostrconnect:// link (NIP-46
 * "log in with a signer app" on websites like RaijinNews) opens the pairing
 * screen with the link filled in.
 */
export function redirectSystemPath({ path }: { path: string; initial: boolean }): string {
  try {
    if (path.startsWith('nostrconnect://')) return `/nostrconnect?from=link&uri=${encodeURIComponent(path)}`;
  } catch {
    // fall through
  }
  return path;
}
