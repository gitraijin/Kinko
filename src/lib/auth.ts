import * as LocalAuthentication from 'expo-local-authentication';

import { askPin, hasPin } from '@/lib/pin';

/** True if the phone has a screen lock (PIN, pattern, password or biometrics). */
export async function hasDeviceLock(): Promise<boolean> {
  try {
    return (await LocalAuthentication.getEnrolledLevelAsync()) !== LocalAuthentication.SecurityLevel.NONE;
  } catch {
    return false;
  }
}

/** True if Kinko can ask for something: its own PIN or the phone's screen lock. */
export async function canAuthenticate(): Promise<boolean> {
  return (await hasPin()) || (await hasDeviceLock());
}

/** The phone's screen lock or a fingerprint, without Kinko's PIN. */
export async function deviceAuthenticate(promptMessage: string): Promise<boolean> {
  try {
    const result = await LocalAuthentication.authenticateAsync({ promptMessage, disableDeviceFallback: false });
    return result.success;
  } catch {
    return false;
  }
}

/**
 * Asks for Kinko's PIN if one is set (a fingerprint works there too), else
 * for the screen lock. Resolves true when confirmed.
 */
export async function authenticate(promptMessage: string): Promise<boolean> {
  if (await hasPin()) return askPin(promptMessage);
  return deviceAuthenticate(promptMessage);
}
