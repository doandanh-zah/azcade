import { useQueryClient } from '@tanstack/react-query'
import { type Href, router, usePathname, useSitemap } from 'expo-router'
import { createContext, type PropsWithChildren, useContext, useState } from 'react'
import { View } from 'react-native'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { useSeekerWallet } from '@/components/seeker-wallet-provider'
import { TabBar, type TabKey } from '@/components/ui/chrome'
import { getAuthSessionId, setAuthToken } from '@/features/data/auth-token'
import { spacing } from '@/theme'
import { restoreDeviceGames, setDeviceGamesEnabled } from './device-games'
import { DeviceGamesSheet } from './device-games-sheet'

type EnterOptions = { deferDeviceConsent?: boolean }

interface Session {
  signedIn: boolean
  enter: (mode: 'create' | 'returning', options?: EnterOptions) => Promise<void>
  disconnect: () => void
  invalidate: (expectedSessionId: number) => void
}
const SessionContext = createContext<Session | null>(null)
export function useSession() {
  const session = useContext(SessionContext)
  if (!session) throw new Error('SessionProvider missing')
  return session
}

export function useSignedIn() {
  return useContext(SessionContext)?.signedIn ?? false
}

export function useSessionInvalidation() {
  return useContext(SessionContext)?.invalidate
}

const playerQueries = [
  'player',
  'onboarding-player',
  'wallet',
  'played-games',
  'achievements',
  'achievement-list',
  'round-owner',
  'round-notice',
  'checkout-quote',
]

export function SessionProvider({ children }: PropsWithChildren) {
  const [status, setStatus] = useState<'out' | 'ask' | 'in'>('out')
  const cache = useQueryClient()
  const seekerWallet = useSeekerWallet()
  const signedIn = status !== 'out'

  async function enter(mode: 'create' | 'returning', options?: EnterOptions) {
    const choice = await restoreDeviceGames()
    if (mode === 'create') {
      cache.setQueryData(['played-games'], [])
    }
    setStatus(choice === null && !options?.deferDeviceConsent ? 'ask' : 'in')
  }

  async function choose(enabled: boolean) {
    await setDeviceGamesEnabled(enabled)
    await cache.invalidateQueries({ queryKey: ['device-games'] })
    setStatus('in')
  }

  function invalidate(expectedSessionId: number) {
    if (getAuthSessionId() !== expectedSessionId) return
    setAuthToken(null)
    setStatus('out')
    cache.removeQueries({
      predicate: ({ queryKey }) => playerQueries.some((key) => queryKey[0] === key),
    })
  }

  function disconnect() {
    setAuthToken(null)
    void seekerWallet.disconnect?.().catch(() => undefined)
    setStatus('out')
    cache.clear()
  }

  return (
    <SessionContext.Provider value={{ signedIn, enter, disconnect, invalidate }}>
      {children}
      <LobbyTabs />
      {status === 'ask' && <DeviceGamesSheet onChoice={choose} />}
    </SessionContext.Provider>
  )
}

const LOBBY_TABS: readonly TabKey[] = ['home', 'rewards', 'library', 'profile']

function LobbyTabs() {
  const pathname = usePathname()
  const routes = useSitemap()?.children
  const { bottom } = useSafeAreaInsets()
  const active = LOBBY_TABS.find((key) => '/' + key === pathname)
  // Revised root screens render their Figma tabs. Other routes retain their navigation.
  if (pathname === '/' || pathname === '/home' || pathname === '/library' || pathname === '/profile' || !active)
    return null
  function select(tab: TabKey) {
    const path = '/' + tab
    if (tab !== active && routes?.some((route) => route.href === path)) router.replace(path as Href)
  }
  return (
    <View style={{ position: 'absolute', left: spacing[5], right: spacing[5], bottom: bottom + spacing[4] }}>
      <TabBar active={active} onSelect={select} />
    </View>
  )
}
