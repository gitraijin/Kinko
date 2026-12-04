import { useEffect, useState } from 'react';

import { type BunkerState, onBunkerChanged, signer } from '@signer';

/** Live bunker state: reloads on every native change. */
export function useBunker(): { bunker: BunkerState | null; reload: () => void } {
  const [bunker, setBunker] = useState<BunkerState | null>(null);
  const [tick, setTick] = useState(0);

  useEffect(() => {
    let alive = true;
    const load = () =>
      signer()
        .getBunker()
        .then((b) => alive && setBunker(b))
        .catch(() => {});
    load();
    const sub = onBunkerChanged(load);
    // Latency and counters change without events too; refresh now and then.
    const timer = setInterval(load, 3000);
    return () => {
      alive = false;
      sub?.remove();
      clearInterval(timer);
    };
  }, [tick]);

  return { bunker, reload: () => setTick((n) => n + 1) };
}
