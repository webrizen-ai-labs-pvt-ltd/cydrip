import { Manrope_400Regular } from '@expo-google-fonts/manrope/400Regular';
import { Manrope_500Medium } from '@expo-google-fonts/manrope/500Medium';
import { Manrope_600SemiBold } from '@expo-google-fonts/manrope/600SemiBold';
import { Manrope_700Bold } from '@expo-google-fonts/manrope/700Bold';
import { Manrope_800ExtraBold } from '@expo-google-fonts/manrope/800ExtraBold';
import { useFonts } from 'expo-font';
import { DarkTheme, DefaultTheme, SplashScreen, Stack, ThemeProvider } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import { useEffect, useMemo, useState } from 'react';
import { useColorScheme } from 'react-native';

import { getDb } from '@/lib/db';
import { loadPlan } from '@/lib/navigate';
import { loadSettings } from '@/lib/settings';
// Importing the tracker also registers the background GPS task before any screen renders.
import { reconcileRide } from '@/lib/tracker';
import { colors, fonts, setScheme } from '@/theme';

SplashScreen.preventAutoHideAsync();

export default function RootLayout() {
  const [loaded] = useFonts({
    Manrope_400Regular,
    Manrope_500Medium,
    Manrope_600SemiBold,
    Manrope_700Bold,
    Manrope_800ExtraBold,
  });

  // Day or night follows the phone. The whole app is redrawn when it changes.
  const dark = useColorScheme() !== 'light';
  setScheme(dark ? 'dark' : 'light');
  const theme = useMemo(() => {
    const base = dark ? DarkTheme : DefaultTheme;
    return {
      ...base,
      colors: {
        ...base.colors,
        primary: colors.paper,
        background: colors.ink,
        card: colors.ink,
        text: colors.paper,
        border: colors.kerb,
      },
    };
  }, [dark]);

  const [ready, setReady] = useState(false);

  useEffect(() => {
    // Open storage, restore settings and any ride in progress before the first screen renders.
    Promise.all([getDb(), loadSettings(), loadPlan(), reconcileRide()])
      .catch((e) => console.warn('[cydrip] startup failed', e))
      .finally(() => setReady(true));
  }, []);

  useEffect(() => {
    if (loaded && ready) SplashScreen.hideAsync();
  }, [loaded, ready]);

  if (!loaded || !ready) return null;

  return (
    <ThemeProvider value={theme}>
      <StatusBar style={dark ? 'light' : 'dark'} />
      <Stack
        key={dark ? 'night' : 'day'}
        screenOptions={{
          headerStyle: { backgroundColor: colors.ink },
          headerTintColor: colors.paper,
          headerTitleStyle: { fontFamily: fonts.bodySemi },
          headerShadowVisible: false,
          contentStyle: { backgroundColor: colors.ink },
        }}
      >
        <Stack.Screen name="(tabs)" options={{ headerShown: false }} />
        <Stack.Screen name="ride/[id]" options={{ title: '' }} />
        <Stack.Screen name="destination" options={{ title: 'Where to?', presentation: 'modal' }} />
        <Stack.Screen name="snap/[id]" options={{ headerShown: false, presentation: 'fullScreenModal' }} />
      </Stack>
    </ThemeProvider>
  );
}
