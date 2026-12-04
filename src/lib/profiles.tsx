import * as SecureStore from 'expo-secure-store';
import { createContext, type ReactNode, useContext, useEffect, useMemo, useState } from 'react';

import { usePreferences } from './preferences';

/** Relays to look up our own accounts' profiles (kind 0) on. */
const RELAYS = ['wss://relay.raijinhub.com', 'wss://purplepag.es', 'wss://relay.primal.net', 'wss://relay.damus.io', 'wss://nos.lol'];
const CACHE_KEY = 'kinko.profiles.v1';
const TIMEOUT = 7000;

export type Profile = { name?: string; picture?: string; nip05?: string; createdAt: number };
type Profiles = Record<string, Profile>;

function parse(content: string, createdAt: number): Profile | null {
  try {
    const m = JSON.parse(content) as Record<string, unknown>;
    const str = (v: unknown) => (typeof v === 'string' && v.trim() ? v.trim().slice(0, 300) : undefined);
    const picture = str(m.picture);
    return {
      name: str(m.display_name) ?? str(m.displayName) ?? str(m.name),
      picture: picture && /^https:\/\//i.test(picture) ? picture : undefined,
      nip05: str(m.nip05),
      createdAt,
    };
  } catch {
    return null;
  }
}

/** Newest kind 0 per pubkey from a few relays; gives up after a few seconds. */
export function fetchProfiles(pubkeys: string[]): Promise<Profiles> {
  return new Promise((resolve) => {
    const found: Profiles = {};
    let open = RELAYS.length;
    const sockets: WebSocket[] = [];
    const finish = () => {
      sockets.forEach((ws) => {
        try {
          ws.close();
        } catch {}
      });
      resolve(found);
    };
    const timer = setTimeout(finish, TIMEOUT);
    const done = () => {
      open -= 1;
      if (open <= 0) {
        clearTimeout(timer);
        finish();
      }
    };
    for (const url of RELAYS) {
      let ended = false;
      const end = () => {
        if (!ended) {
          ended = true;
          done();
        }
      };
      try {
        const ws = new WebSocket(url);
        sockets.push(ws);
        ws.onopen = () => ws.send(JSON.stringify(['REQ', 'kinko-p', { kinds: [0], authors: pubkeys, limit: pubkeys.length * 2 }]));
        ws.onmessage = (msg) => {
          try {
            const data = JSON.parse(String(msg.data));
            if (data[0] === 'EVENT' && data[2]?.kind === 0 && pubkeys.includes(data[2].pubkey)) {
              const ev = data[2];
              if ((found[ev.pubkey]?.createdAt ?? 0) < ev.created_at) {
                const p = parse(ev.content, ev.created_at);
                if (p) found[ev.pubkey] = p;
              }
            } else if (data[0] === 'EOSE' || data[0] === 'CLOSED') end();
          } catch {}
        };
        ws.onerror = end;
        ws.onclose = end;
      } catch {
        end();
      }
    }
  });
}

type Ctx = { profiles: Profiles; refresh: (pubkeys: string[]) => void };
const ProfileContext = createContext<Ctx>({ profiles: {}, refresh: () => {} });

/** Profiles of our accounts: cached, refreshed from relays once per start (if allowed). */
export function ProfilesProvider({ children }: { children: ReactNode }) {
  const { loadProfiles } = usePreferences();
  const [profiles, setProfiles] = useState<Profiles>({});
  const [asked, setAsked] = useState<string>('');

  useEffect(() => {
    SecureStore.getItemAsync(CACHE_KEY)
      .then((raw) => raw && setProfiles((p) => ({ ...(JSON.parse(raw) as Profiles), ...p })))
      .catch(() => {});
  }, []);

  useEffect(() => {
    if (!loadProfiles || !asked) return;
    const pubkeys = asked.split(',');
    fetchProfiles(pubkeys).then((fresh) => {
      if (!Object.keys(fresh).length) return;
      setProfiles((current) => {
        const next = { ...current };
        for (const [k, v] of Object.entries(fresh)) if ((next[k]?.createdAt ?? 0) <= v.createdAt) next[k] = v;
        SecureStore.setItemAsync(CACHE_KEY, JSON.stringify(next)).catch(() => {});
        return next;
      });
    });
  }, [asked, loadProfiles]);

  const value = useMemo<Ctx>(
    () => ({
      profiles: loadProfiles ? profiles : {},
      refresh: (pubkeys) => {
        const key = [...pubkeys].sort().join(',');
        if (key) setAsked((old) => (old === key ? old : key));
      },
    }),
    [profiles, loadProfiles],
  );
  return <ProfileContext.Provider value={value}>{children}</ProfileContext.Provider>;
}

/** The profiles of these pubkeys (and a lookup when they are new). */
export function useProfiles(pubkeys: string[]): Profiles {
  const { profiles, refresh } = useContext(ProfileContext);
  const key = [...pubkeys].sort().join(',');
  useEffect(() => {
    if (key) refresh(key.split(','));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key]);
  return profiles;
}
