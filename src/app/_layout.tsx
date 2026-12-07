import { SpaceGrotesk_400Regular, SpaceGrotesk_500Medium, SpaceGrotesk_700Bold, useFonts } from '@expo-google-fonts/space-grotesk';
import { Stack } from 'expo-router';
import * as SplashScreen from 'expo-splash-screen';
import { StatusBar } from 'expo-status-bar';
import { useEffect } from 'react';

import { LockGate } from '@/components/LockGate';
import { PinPrompt } from '@/components/PinPrompt';
import { PreferencesProvider, usePreferences } from '@/lib/preferences';
import { ProfilesProvider } from '@/lib/profiles';
import { ThemeProvider, useTheme } from '@/theme';

SplashScreen.preventAutoHideAsync().catch(() => {});

export default function RootLayout() {
  return (
    <ThemeProvider>
      <PreferencesProvider>
        <ProfilesProvider>
          <App />
        </ProfilesProvider>
      </PreferencesProvider>
    </ThemeProvider>
  );
}

function App() {
  const { colors, dark, loaded: themeLoaded } = useTheme();
  const { loaded: prefsLoaded } = usePreferences();
  const [fontsLoaded, fontError] = useFonts({ SpaceGrotesk_400Regular, SpaceGrotesk_500Medium, SpaceGrotesk_700Bold });
  const ready = (fontsLoaded || fontError !== null) && themeLoaded && prefsLoaded;

  useEffect(() => {
    if (ready) SplashScreen.hideAsync().catch(() => {});
  }, [ready]);

  if (!ready) return null;
  return (
    <>
      <LockGate>
        <StatusBar style={dark ? 'light' : 'dark'} />
        <Stack screenOptions={{ headerShown: false, contentStyle: { backgroundColor: colors.bg }, animation: 'slide_from_right' }} />
      </LockGate>
      <PinPrompt />
    </>
  );
}
