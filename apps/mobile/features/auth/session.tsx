import AsyncStorage from '@react-native-async-storage/async-storage'
import { useQueryClient } from '@tanstack/react-query'
import { type Href, router, usePathname, useSitemap } from 'expo-router'
import { createContext, type PropsWithChildren, useContext, useState } from 'react'
import { View } from 'react-native'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { TabBar, type TabKey } from '@/components/ui/chrome'
import { spacing } from '@/theme'
import { restoreDeviceGames, setDeviceGamesEnabled } from './device-games'
import { mockPlayerCreated } from './sign-in'
import { DeviceGamesSheet } from './device-games-sheet'

interface Session {
  signedIn: boolean
  enter: (mode: 'create' | 'returning') => Promise<void>
  disconnect: () => void
}
const SessionContext = createContext<Session | null>(null)
export function useSession() {
  const session = useContext(SessionContext)
  if (!session) throw new Error('SessionProvider missing')
  return session
}

export function SessionProvider({ children }: PropsWithChildren) {
  const [status, setStatus] = useState<'out' | 'ask' | 'in'>('out')
  const cache = useQueryClient()
  const signedIn = status !== 'out'
  async function enter(mode: 'create' | 'returning') {
    const choice = await restoreDeviceGames()
    if (mode === 'create') {
      await AsyncStorage.setItem(mockPlayerCreated, 'true')
      cache.setQueryData(['played-games'], [])
    }
    setStatus(choice === null ? 'ask' : 'in')
  }
  async function choose(enabled: boolean) {
    await setDeviceGamesEnabled(enabled)
    await cache.invalidateQueries({ queryKey: ['device-games'] })
    setStatus('in')
  }
  function disconnect() {
    setStatus('out')
    cache.clear()
  }
  return (
    <SessionContext.Provider value={{ signedIn, enter, disconnect }}>
      {children}
      {signedIn && <LobbyTabs />}
      {status === 'ask' && <DeviceGamesSheet onChoice={choose} />}
    </SessionContext.Provider>
  )
}

function LobbyTabs() {
  const pathname = usePathname()
  const routes = useSitemap()?.children
  const { bottom } = useSafeAreaInsets()
  const active = (['home', 'canvas', 'library', 'search'] as TabKey[]).find((key) => '/' + key === pathname)
  if (!active && pathname !== '/') return null
  function select(tab: TabKey) {
    const path = '/' + tab
    if (tab !== active && routes?.some((route) => route.href === path)) router.replace(path as Href)
  }
  return (
    <View style={{ position: 'absolute', left: spacing[5], right: spacing[5], bottom: bottom + spacing[4] }}>
      <TabBar active={active ?? 'home'} onSelect={select} />
    </View>
  )
}
