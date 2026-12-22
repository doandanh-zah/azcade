import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { cleanup, fireEvent, render, waitFor } from '@testing-library/react-native'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import GameScreen from '@/app/game'
import { createApiClient, DEFAULT_API_BASE, setClient } from '@/features/data/client'

const { installer } = vi.hoisted(() => ({
  installer: {
    installed: false,
    stage: 'idle',
    errorMessage: null as string | null,
    launch: vi.fn(),
    install: vi.fn(),
    openInstallPermissionSettings: vi.fn(),
    dismissPermissionGuide: vi.fn(),
  },
}))
vi.mock('expo-router', () => ({
  router: { canGoBack: () => true, back: vi.fn(), replace: vi.fn() },
  useLocalSearchParams: () => ({ slug: 'real-game' }),
}))
vi.mock('@/components/ui/icon', () => ({ Icon: () => null }))
vi.mock('expo-image', () => ({ Image: () => null }))
vi.mock('@/features/install/use-apk-install', () => ({ useGameInstall: () => installer }))
const game = {
  id: 'real-game',
  name: 'Published Game',
  maker: null,
  description: 'Actual catalog description.',
  category: 'adventure',
  themeKey: 'tideTiles',
  icon: { kind: 'url', url: 'https://cdn.example.invalid/icon.jpg' },
  keyArt: { kind: 'url', url: 'https://cdn.example.invalid/art.jpg' },
  screenshots: [],
  azcPerRound: null,
  price: { kind: 'free' },
  owned: true,
}
beforeEach(() => {
  installer.installed = false
  installer.stage = 'idle'
  installer.errorMessage = null
  installer.launch.mockReset().mockResolvedValue(true)
  installer.install.mockReset()
  setClient(
    createApiClient({
      apiBaseUrl: DEFAULT_API_BASE,
      fetch: vi.fn<typeof fetch>().mockResolvedValue(new Response(JSON.stringify(game))),
    }),
  )
})
afterEach(async () => {
  await cleanup()
  setClient(undefined)
})
async function detail() {
  const screen = await render(
    <QueryClientProvider client={new QueryClient()}>
      <GameScreen />
    </QueryClientProvider>,
  )
  await screen.findByText('Published Game')
  return screen
}
it('renders authoritative information without inventing unsupported design content', async () => {
  const screen = await detail()
  expect(screen.getByText(game.description)).toBeTruthy()
  expect(screen.getByText('Adventure')).toBeTruthy()
  expect(screen.getByText('Android game')).toBeTruthy()
  for (const unsupported of ['Developer', 'Ratings & Reviews', 'Awards & Badges', 'What’s New', 'Your progress'])
    expect(screen.queryByText(unsupported)).toBeNull()
  await fireEvent.press(screen.getByRole('button', { name: 'Install' }))
  expect(installer.install).toHaveBeenCalledTimes(1)
})
it('uses the installed Open action and reports native launch failure', async () => {
  installer.installed = true
  installer.launch.mockResolvedValue(false)
  const screen = await detail()
  await fireEvent.press(screen.getByRole('button', { name: 'Open game' }))
  await screen.findByText('Could not open this game.')
  expect(installer.install).not.toHaveBeenCalled()
})
it('blocks repeated install while native installation is pending', async () => {
  installer.stage = 'installing'
  const screen = await detail()
  await fireEvent.press(screen.getByRole('button', { name: 'Confirm in Android' }))
  await waitFor(() => expect(installer.install).not.toHaveBeenCalled())
  expect(screen.getByText('Review the Android prompt to finish installing.')).toBeTruthy()
})
