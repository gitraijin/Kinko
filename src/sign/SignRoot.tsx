import { SpaceGrotesk_400Regular, SpaceGrotesk_500Medium, SpaceGrotesk_700Bold, useFonts } from '@expo-google-fonts/space-grotesk';
import { StatusBar } from 'expo-status-bar';
import { SafeAreaProvider } from 'react-native-safe-area-context';

import { PinPrompt } from '@/components/PinPrompt';
import { PreferencesProvider, usePreferences } from '@/lib/preferences';
import { ProfilesProvider } from '@/lib/profiles';
import { ThemeProvider, useTheme } from '@/theme';

import { SignScreen } from './SignScreen';

/** Root component of SignActivity ("KinkoSign"), next to the router app. */
export default function SignRoot() {
  return (
    <SafeAreaProvider>
      <ThemeProvider>
        <PreferencesProvider>
          <ProfilesProvider>
            <Ready />
          </ProfilesProvider>
        </PreferencesProvider>
      </ThemeProvider>
    </SafeAreaProvider>
  );
}

function Ready() {
  const { dark, loaded } = useTheme();
  const prefs = usePreferences();
  const [fontsLoaded, fontError] = useFonts({ SpaceGrotesk_400Regular, SpaceGrotesk_500Medium, SpaceGrotesk_700Bold });
  if (!loaded || !prefs.loaded || (!fontsLoaded && !fontError)) return null;
  return (
    <>
      <StatusBar style={dark ? 'light' : 'dark'} />
      <SignScreen />
      <PinPrompt />
    </>
  );
}
