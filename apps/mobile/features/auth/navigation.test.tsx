import AsyncStorage from '@react-native-async-storage/async-storage'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { act, cleanup, fireEvent, render } from '@testing-library/react-native'
import { afterEach, expect, it, vi } from 'vitest'
import Entry from '@/app/index'
import { getClient, setClient } from '@/features/data/client'
import { createMockClient } from '@/features/data/mock/mock-client'
import { SessionProvider } from './session'

const replace = vi.hoisted(() => vi.fn())
vi.mock('expo-router', () => ({
  useLocalSearchParams: () => ({}),
  usePathname: () => '/home',
  useSitemap: () => ({ children: [{ href: '/home' }, { href: '/library' }] }),
  router: { replace },
  Redirect: ({ href }: { href: string }) => {
    replace(href)
    return null
  },
}))
vi.mock('@/components/ui/icon', () => ({ Icon: () => null }))
vi.mock('@react-native-clipboard/clipboard', () => ({ default: {} }))

afterEach(async () => {
  await cleanup()
  await AsyncStorage.clear()
  setClient(undefined)
})

it('requires sign-in, creates a player, asks once on Home and switches tabs', async () => {
  setClient(createMockClient({ latencyMs: 0 }))
  const screen = await render(
    <QueryClientProvider client={new QueryClient()}>
      <SessionProvider>
        <Entry />
      </SessionProvider>
    </QueryClientProvider>,
  )
  expect(screen.queryByText('Library')).toBeNull()
  for (const name of ['Connect wallet', 'Sign in', 'Create my player', 'Allow']) {
    await fireEvent.press(screen.getByRole('button', { name }))
    await act(async () => {
      if (name === 'Connect wallet' || name === 'Sign in') await new Promise((resolve) => setTimeout(resolve, 800))
    })
  }
  expect(replace).toHaveBeenCalledWith('/home')
  expect((await getClient().deviceGames.list()).enabled).toBe(true)
  await fireEvent.press(screen.getByText('Library'))
  expect(replace).toHaveBeenLastCalledWith('/library')
}, 10000)
