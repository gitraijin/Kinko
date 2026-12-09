import type { Translate } from '@/i18n';

export const MINUTE = 60_000;
export const HOUR = 60 * MINUTE;
export const DAY = 24 * HOUR;

/** How long a choice can be remembered (approval screen). */
export const REMEMBER_FOR = [15 * MINUTE, HOUR, 4 * HOUR, 8 * HOUR, 12 * HOUR, DAY, 7 * DAY];

/** How much a running session can be extended by. */
export const EXTEND_BY = [15 * MINUTE, HOUR, 4 * HOUR, 12 * HOUR, DAY, 7 * DAY];

/** The countdown starts to pulse (and offers more time) this long before the end. */
export const ENDING_SOON = 5 * MINUTE;

/** "15 min", "1 hour", "4 hours", "1 day", "7 days". */
export function durationLabel(t: Translate, ms: number): string {
  if (ms < HOUR) return t('dur.min', { n: Math.round(ms / MINUTE) });
  if (ms < DAY) {
    const n = Math.round(ms / HOUR);
    return n === 1 ? t('dur.hour') : t('dur.hours', { n });
  }
  const n = Math.round(ms / DAY);
  return n === 1 ? t('dur.day') : t('dur.days', { n });
}

/** The new end of a session extended by `ms` (counted from its end, or now if over). */
export function extended(until: number, ms: number): number {
  return Math.max(until, Date.now()) + ms;
}
