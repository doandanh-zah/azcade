import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { act, cleanup, render, screen, waitFor, within } from '@testing-library/react-native'
import { StyleSheet, View } from 'react-native'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import Profile from '@/app/profile'
import Settings from '@/app/settings'
import { createApiClient, DEFAULT_API_BASE, setClient } from '@/features/data/client'
import { ClientError } from '@/features/data/client-error'
import type { Player } from '@/features/data/types'
import { colors, metrics } from '@/theme'

const { session } = vi.hoisted(() => ({
  session: { signedIn: true, enter: vi.fn(), disconnect: vi.fn() },
}))
vi.mock('expo-router', () => ({ router: { back: vi.fn(), replace: vi.fn() }, Redirect: () => null }))
vi.mock('expo-image', () => ({
  Image: ({ tintColor, style }: { tintColor: string; style: object }) => (
    <View testID="glyph" style={[style, { backgroundColor: tintColor }]} />
  ),
}))
vi.mock('expo-constants', () => ({ default: {} }))
vi.mock('@/features/auth/session', () => ({ useSession: () => session }))
vi.mock('@/features/auth/sign-in-screen', () => ({ SignIn: () => null }))
vi.mock('@/components/ui/icon', () => ({ Icon: () => null }))

const CHECK = 'profile-chip-verified-icon'
const LOCK = 'profile-chip-private-icon'
const hidden = { includeHiddenElements: true }

const player = (seekerVerified: boolean, displayName = 'Player'): Player => ({
  sgtMint: seekerVerified ? 'SgtMint1111111111111111111111111111111111111' : null,
  wallet: 'SeekerWa11et11111111111111111111111111111111',
  seekerVerified,
  displayName,
  paint: { balance: 0, earnedToday: 0, dailyCap: null },
  rank: null,
  pixelsSprayed: 0,
  hasSeasonPass: false,
})

const getPlayer = vi.fn<() => Promise<Player>>()
let cache: QueryClient
const open = (Component: typeof Profile | typeof Settings) =>
  render(
    <QueryClientProvider client={cache}>
      <Component />
    </QueryClientProvider>,
  )

beforeEach(() => {
  session.signedIn = true
  cache = new QueryClient()
  const client = createApiClient({ apiBaseUrl: DEFAULT_API_BASE, fetch: vi.fn() })
  client.getPlayer = getPlayer
  setClient(client)
})

afterEach(async () => {
  await cleanup()
  cache.clear()
  getPlayer.mockReset()
  setClient(undefined)
})

function expectNotVerified() {
  expect(screen.queryAllByTestId(CHECK, hidden)).toHaveLength(0)
  expect(screen.queryByText('Seeker verified')).toBeNull()
  expect(screen.queryByText('Verified')).toBeNull()
}

it('shows decorative check and lock icons for a confirmed SGT', async () => {
  getPlayer.mockResolvedValue(player(true))
  await open(Profile)
  expect(await screen.findAllByText('Seeker verified')).toHaveLength(1)
  expect(screen.getAllByText('Verified')).toHaveLength(1)
  expect(screen.getAllByText('Only you can see this')).toHaveLength(1)
  // One check for the identity chip and one for the linked wallet.
  expect(screen.getAllByTestId(CHECK, hidden)).toHaveLength(2)
  expect(screen.getAllByTestId(LOCK, hidden)).toHaveLength(1)
  // Screen readers skip both icons.
  expect(screen.queryAllByTestId(CHECK)).toHaveLength(0)
  expect(screen.queryAllByTestId(LOCK)).toHaveLength(0)
  for (const [id, glyph, tint] of [
    [CHECK, metrics.profileChip.verified, colors.status.success],
    [LOCK, metrics.profileChip.private, colors.mobileLobby.profileHint],
  ] as const) {
    const slot = screen.getAllByTestId(id, hidden)[0]
    expect(StyleSheet.flatten(slot.props.style)).toMatchObject({ width: 11, height: 11, flexShrink: 0 })
    expect(StyleSheet.flatten(within(slot).getByTestId('glyph', hidden).props.style)).toMatchObject({
      ...glyph,
      backgroundColor: tint,
    })
  }
})

it('keeps only the lock for a player without an SGT', async () => {
  getPlayer.mockResolvedValue(player(false))
  await open(Profile)
  expect(await screen.findByText('Seeker not verified')).toBeTruthy()
  expect(screen.getAllByTestId(LOCK, hidden)).toHaveLength(1)
  expectNotVerified()
})

it('shows no chip while the player loads or when the first load fails', async () => {
  let fail = (_error: Error) => {}
  getPlayer.mockReturnValue(new Promise((_resolve, reject) => (fail = reject)))
  await open(Profile)
  expect(screen.getByText('Loading profile…')).toBeTruthy()
  expectNotVerified()
  await act(async () => fail(new ClientError('INTERNAL', 'down')))
  expect(await screen.findByText('Could not load your profile.')).toBeTruthy()
  expectNotVerified()
  expect(screen.queryAllByTestId(LOCK, hidden)).toHaveLength(0)
})

it('drops the verified chips when a refresh finds an expired session', async () => {
  getPlayer.mockResolvedValueOnce(player(true))
  await open(Profile)
  expect(await screen.findByText('Seeker verified')).toBeTruthy()
  getPlayer.mockRejectedValueOnce(new ClientError('UNAUTHORIZED', 'expired'))
  await act(async () => {
    await cache.refetchQueries({ queryKey: ['player'] })
  })
  // React Query notifies on a timer, so the failed refresh can render after act returns.
  await waitFor(expectNotVerified)
  // Unknown is not the same as a confirmed missing SGT.
  expect(screen.queryByText('Seeker not verified')).toBeNull()
  expect(screen.getByText('Seeker wallet')).toBeTruthy()
  expect(screen.getByText('Only you can see this')).toBeTruthy()
})

it.each([Profile, Settings])('shows no chip to a guest', async (Component) => {
  session.signedIn = false
  await open(Component)
  expectNotVerified()
  expect(screen.queryAllByTestId(LOCK, hidden)).toHaveLength(0)
  expect(getPlayer).not.toHaveBeenCalled()
})

it('lets chips wrap and never truncates long names or scaled labels', async () => {
  const name = 'Averyveryveryverylongdisplayname '.repeat(4).trim()
  getPlayer.mockResolvedValue(player(true, name))
  await open(Profile)
  expect((await screen.findByText(name)).props.numberOfLines).toBeUndefined()
  const label = screen.getByText('Only you can see this')
  expect(label.props.numberOfLines).toBeUndefined()
  expect(label.props.allowFontScaling).not.toBe(false)
  expect(StyleSheet.flatten(label.props.style)).toMatchObject({ flexShrink: 1 })
  const chip = label.parent
  expect(StyleSheet.flatten(chip?.props.style)).toMatchObject({
    flexDirection: 'row',
    maxWidth: '100%',
    minHeight: 20,
  })
  expect(StyleSheet.flatten(chip?.props.style).height).toBeUndefined()
  expect(StyleSheet.flatten(chip?.parent?.props.style)).toMatchObject({ flexWrap: 'wrap' })
})

it('bundles a small, self-contained lock SVG placed as in the Figma slot', () => {
  const svg = readFileSync(join(__dirname, '../../assets/profile/lock.svg'), 'utf8')
  expect(svg.length).toBeLessThan(2048)
  // The glyph box is 7.24167 x 8.61667 at (1.87917, 1.42083) in the 11 x 11 slot.
  expect(svg).toContain('width="11" height="11" viewBox="-1.87917 -1.42083 11 11"')
  expect(svg).not.toMatch(/<script|<image|href|url\(|data:/i)
})
