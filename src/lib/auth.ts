import * as LocalAuthentication from 'expo-local-authentication';

/** True if the phone has a screen lock (PIN, pattern, password or biometrics). */
export async function canAuthenticate(): Promise<boolean> {
  try {
    return (await LocalAuthentication.getEnrolledLevelAsync()) !== LocalAuthentication.SecurityLevel.NONE;
  } catch {
    return false;
  }
}

/** Asks for the screen lock or a fingerprint. Resolves true when confirmed. */
export async function authenticate(promptMessage: string): Promise<boolean> {
  try {
    const result = await LocalAuthentication.authenticateAsync({ promptMessage, disableDeviceFallback: false });
    return result.success;
  } catch {
    return false;
  }
}
