import { useFonts } from 'expo-font'
import { Stack, useSitemap } from 'expo-router'
import * as SplashScreen from 'expo-splash-screen'
import { StatusBar } from 'expo-status-bar'
import { useEffect } from 'react'
import 'react-native-reanimated'
import { AppProviders } from '@/components/app-providers'
import { SessionProvider, useSession } from '@/features/auth/session'
import { colors } from '@/theme'
import { fontFiles } from '@/theme/fonts'

SplashScreen.preventAutoHideAsync()

export default function RootLayout() {
  const [fontsLoaded, fontError] = useFonts(fontFiles)

  useEffect(() => {
    if (fontsLoaded || fontError) SplashScreen.hideAsync()
  }, [fontsLoaded, fontError])

  if (!fontsLoaded && !fontError) return null

  return (
    <AppProviders>
      <SessionProvider>
        <LobbyStack />
      </SessionProvider>
      <StatusBar style="light" />
    </AppProviders>
  )
}

function LobbyStack() {
  const { signedIn } = useSession()
  const routes = useSitemap()?.children.filter(
    (route) => !route.isGenerated && !route.isInternal && route.href !== '/' && route.href !== '/dev/gallery',
  )
  return (
    <Stack screenOptions={{ headerShown: false, contentStyle: { backgroundColor: colors.base.bg } }}>
      <Stack.Screen name="index" />
      <Stack.Screen name="dev/gallery" />
      <Stack.Protected guard={signedIn}>
        {routes?.map((route) => (
          <Stack.Screen key={route.contextKey} name={route.filename.replace(/\.[jt]sx?$/, '')} />
        ))}
      </Stack.Protected>
    </Stack>
  )
}
