import { useState } from 'react';

import { ExtendSheet } from '@/components/ExtendSheet';
import { extended } from '@/lib/durations';
import { type ActiveSession, signer } from '@signer';

/** Extend or end running sessions; `sheet` must be rendered by the screen. */
export function useSessionActions(reload: () => Promise<unknown>, now: number) {
  const [open, setOpen] = useState<{ session: ActiveSession; title: string } | null>(null);

  const setUntil = async (x: ActiveSession, until: number) => {
    await signer().setPermission(x.appId, x.type, x.kind, x.allow, until, x.scope);
    await reload();
  };
  const end = async (x: ActiveSession) => {
    await signer().deletePermission(x.appId, x.type, x.kind, x.scope);
    await reload();
  };

  const sheet = open ? (
    <ExtendSheet
      title={open.title}
      until={open.session.until}
      now={now}
      onExtend={(until) => {
        setUntil(open.session, until);
        setOpen(null);
      }}
      onEnd={() => {
        end(open.session);
        setOpen(null);
      }}
      onClose={() => setOpen(null)}
    />
  ) : null;

  return {
    sheet,
    /** Opens the choice of how much longer. */
    choose: (session: ActiveSession, title: string) => setOpen({ session, title }),
    /** Adds `ms` right away (the pop-up button). */
    extend: (x: ActiveSession, ms: number) => setUntil(x, extended(x.until, ms)),
    end,
  };
}
