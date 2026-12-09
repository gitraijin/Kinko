import * as SecureStore from 'expo-secure-store';

import { signer } from '@signer';

/**
 * Kinko's own PIN, instead of (or besides) the phone's screen lock. Only a
 * salted PBKDF2 hash is kept, in the Android keystore-backed SecureStore.
 * Wrong PINs lock the pad for a while, longer each time.
 */
const KEY = 'kinko.pin.v1';

type Saved = { salt: string; hash: string; fails: number; lockedUntil: number };

async function load(): Promise<Saved | null> {
  try {
    const raw = await SecureStore.getItemAsync(KEY);
    return raw ? (JSON.parse(raw) as Saved) : null;
  } catch {
    return null;
  }
}

async function save(saved: Saved) {
  await SecureStore.setItemAsync(KEY, JSON.stringify(saved));
}

let cached: boolean | null = null;

export async function hasPin(): Promise<boolean> {
  if (cached === null) cached = (await load()) !== null;
  return cached;
}

export const PIN_MIN = 4;
export const PIN_MAX = 8;

function randomHex(bytes: number): string {
  let out = '';
  for (let i = 0; i < bytes; i++)
    out += Math.floor(Math.random() * 256)
      .toString(16)
      .padStart(2, '0');
  // Math.random is enough for a salt: it only has to differ, not be secret.
  return out;
}

export async function setPin(pin: string) {
  const salt = randomHex(16);
  await save({ salt, hash: await signer().hashPin(pin, salt), fails: 0, lockedUntil: 0 });
  cached = true;
}

export async function clearPin() {
  await SecureStore.deleteItemAsync(KEY);
  cached = false;
}

export type PinCheck = { ok: true } | { ok: false; lockedUntil: number };

/** 5 wrong PINs: 30 s pause, then doubling with every further miss (max. 1 h). */
function pause(fails: number): number {
  if (fails < 5) return 0;
  return Math.min(3600, 30 * 2 ** (fails - 5)) * 1000;
}

export async function checkPin(pin: string): Promise<PinCheck> {
  const saved = await load();
  if (!saved) return { ok: true };
  if (saved.lockedUntil > Date.now()) return { ok: false, lockedUntil: saved.lockedUntil };
  if ((await signer().hashPin(pin, saved.salt)) === saved.hash) {
    await save({ ...saved, fails: 0, lockedUntil: 0 });
    return { ok: true };
  }
  const fails = saved.fails + 1;
  const lockedUntil = pause(fails) ? Date.now() + pause(fails) : 0;
  await save({ ...saved, fails, lockedUntil });
  return { ok: false, lockedUntil };
}

export async function lockedUntil(): Promise<number> {
  return (await load())?.lockedUntil ?? 0;
}

// ---------------------------------------------------------------- prompt

export type PinRequest = { prompt: string; mode: 'check' | 'set'; resolve: (result: string | boolean) => void };

type Show = (req: PinRequest) => void;

/** Mounted prompts, newest last (the app and the signing screen are two React roots). */
const prompts: Show[] = [];

/** Each <PinPrompt /> registers itself here; returns the unregister function. */
export function registerPinPrompt(fn: Show): () => void {
  prompts.push(fn);
  return () => {
    const i = prompts.lastIndexOf(fn);
    if (i >= 0) prompts.splice(i, 1);
  };
}

function current(): Show | null {
  return prompts[prompts.length - 1] ?? null;
}

/** Asks for the PIN. True when it was right (or a fingerprint was used instead). */
export function askPin(prompt: string): Promise<boolean> {
  return new Promise((resolve) => {
    const show = current();
    if (!show) return resolve(false);
    show({ prompt, mode: 'check', resolve: (r) => resolve(r === true) });
  });
}

/** Asks for a new PIN twice. The PIN, or null when cancelled. */
export function chooseNewPin(prompt: string): Promise<string | null> {
  return new Promise((resolve) => {
    const show = current();
    if (!show) return resolve(null);
    show({ prompt, mode: 'set', resolve: (r) => resolve(typeof r === 'string' ? r : null) });
  });
}
