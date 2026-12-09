import type { StringKey, Translate } from '@/i18n';
import type { SignType } from '@signer';

/** npub1abcd…wxyz */
export function shortKey(key: string, head = 10, tail = 6): string {
  return key.length <= head + tail + 1 ? key : `${key.slice(0, head)}…${key.slice(-tail)}`;
}

export function ago(t: Translate, time: number): string {
  if (!time) return t('common.never');
  const minutes = Math.floor((Date.now() - time) / 60_000);
  if (minutes < 1) return t('common.justNow');
  if (minutes < 60) return t('common.minutesAgo', { n: minutes });
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return t('common.hoursAgo', { n: hours });
  return t('common.daysAgo', { n: Math.floor(hours / 24) });
}

export function dateTime(time: number, lang: string): string {
  return new Date(time).toLocaleString(lang, { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });
}

const KNOWN_KINDS = new Set([0, 1, 3, 4, 5, 6, 7, 13, 14, 16, 1111, 1984, 9734, 10000, 10002, 10050, 13194, 21027, 22242, 23194, 24133, 24242, 27235, 30023, 30078]);

export function kindName(t: Translate, kind: number): string {
  if (kind < 0) return t('kind.any');
  return KNOWN_KINDS.has(kind) ? t(`kind.${kind}` as StringKey) : t('kind.other', { kind });
}

/** "Sign: Note (1)" or "Decrypt (NIP-44)". */
export function requestLabel(t: Translate, type: SignType, kind: number): string {
  if (type === 'sign_event' && kind >= 0) return t('type.signKind', { kind: `${kindName(t, kind)} (${kind})` });
  return t(`type.${type}`);
}

/** Kinds that change identity-level state: shown with a warning. */
export const SENSITIVE_KINDS = new Set([0, 3, 5, 10000, 10002, 10050, 13194]);
