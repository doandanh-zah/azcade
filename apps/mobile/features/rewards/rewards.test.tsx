import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { cleanup, fireEvent, render } from '@testing-library/react-native'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import Rewards from '@/app/rewards'
import { setAuthToken } from '@/features/data/auth-token'
import { createApiClient, DEFAULT_API_BASE, setClient } from '@/features/data/client'
import type { Player } from '@/features/data/types'

const { replace, session } = vi.hoisted(() => ({
  replace: vi.fn(),
  session: { signedIn: false },
}))

vi.mock('expo-router', () => ({
  router: { replace },
}))
vi.mock('expo-image', () => ({ Image: () => null }))
vi.mock('@/features/auth/session', () => ({
  useSignedIn: () => session.signedIn,
}))
vi.mock('@/components/ui/icon', () => ({ Icon: () => null }))

function renderRewards() {
  return render(
    <QueryClientProvider client={new QueryClient()}>
      <Rewards />
    </QueryClientProvider>,
  )
}

function makePlayer(overrides: Partial<Player> = {}): Player {
  return {
    sgtMint: 'SgtMint1111111111111111111111111111111111111',
    wallet: 'SeekerWa11et11111111111111111111111111111111',
    seekerVerified: true,
    displayName: 'Player',
    azc: { balance: 250, earnedToday: 50, dailyCap: 100 },
    paint: { balance: 250, earnedToday: 50, dailyCap: 100 },
    streakDays: 3,
    rank: null,
    pixelsSprayed: 0,
    hasSeasonPass: false,
    ...overrides,
  }
}

beforeEach(() => {
  session.signedIn = false
  replace.mockReset()
})

afterEach(async () => {
  await cleanup()
  setClient(undefined)
  setAuthToken(null)
  vi.clearAllMocks()
})

describe('Rewards screen', () => {
  it('renders guest state cleanly, never calls /v1/me, and routes Sign in to /profile', async () => {
    const fetchMock = vi.fn<typeof fetch>()
    setClient(createApiClient({ apiBaseUrl: DEFAULT_API_BASE, fetch: fetchMock }))

    const screen = await renderRewards()

    expect(screen.getByText('SGT Unverified')).toBeTruthy()
    expect(screen.getByText('Seeker Genesis Token is required to claim Season 0 $AZC drops.')).toBeTruthy()
    expect(screen.getByText('0 $AZC')).toBeTruthy()
    expect(screen.getByText('0 days')).toBeTruthy()
    expect(screen.getByText('Season 0 Launch Drop')).toBeTruthy()
    expect(screen.getByText('0% platform fee')).toBeTruthy()
    expect(screen.getByText('Drop claims unlock in Season 0')).toBeTruthy()
    expect(fetchMock).not.toHaveBeenCalled()

    await fireEvent.press(screen.getByRole('button', { name: 'Sign in' }))
    expect(replace).toHaveBeenCalledWith('/profile')
  })

  it('renders signed-in non-SGT player with SGT Unverified badge and real off-chain $AZC balance', async () => {
    session.signedIn = true
    setAuthToken('jwt-token')
    const playerPayload = {
      sgtMint: null,
      wallet: 'SeekerWa11et11111111111111111111111111111111',
      seekerVerified: false,
      displayName: null,
      azc: { balance: 42, earnedToday: 12, dailyCap: null },
      rank: null,
      pixelsSprayed: 0,
      hasSeasonPass: false,
    }
    const fetchMock = vi.fn<typeof fetch>(async () => new Response(JSON.stringify(playerPayload), { status: 200 }))
    setClient(createApiClient({ apiBaseUrl: DEFAULT_API_BASE, fetch: fetchMock }))

    const screen = await renderRewards()

    expect(await screen.findByText('42 $AZC')).toBeTruthy()
    expect(screen.getByText('Earned today: 12')).toBeTruthy()
    expect(screen.getByText('Daily cap: [TBD]')).toBeTruthy()
    expect(screen.getByText('SGT Unverified')).toBeTruthy()
    expect(screen.queryByText('Seeker Genesis Token Verified')).toBeNull()
    expect(screen.getByText('0 days')).toBeTruthy()
    expect(screen.getByText('Eligibility: SGT required to claim')).toBeTruthy()
    expect(fetchMock).toHaveBeenCalledTimes(1)
    expect(String(fetchMock.mock.calls[0]?.[0])).toContain('/v1/me')
  })

  it('renders signed-in SGT-verified player with verified badge, $AZC balance, and streak', async () => {
    session.signedIn = true
    setAuthToken('jwt-token')
    const playerPayload = makePlayer()
    const fetchMock = vi.fn<typeof fetch>(async () => new Response(JSON.stringify(playerPayload), { status: 200 }))
    setClient(createApiClient({ apiBaseUrl: DEFAULT_API_BASE, fetch: fetchMock }))

    const screen = await renderRewards()

    expect(await screen.findByText('Seeker Genesis Token Verified')).toBeTruthy()
    expect(screen.queryByText('SGT Unverified')).toBeNull()
    expect(screen.getByText('250 $AZC')).toBeTruthy()
    expect(screen.getByText('Earned today: 50')).toBeTruthy()
    expect(screen.getByText('Daily cap: 100')).toBeTruthy()
    expect(screen.getByText('3 days')).toBeTruthy()
    expect(screen.getByText('Eligibility: Seeker Genesis Token Verified')).toBeTruthy()
    expect(screen.getByText('Drop claims unlock in Season 0')).toBeTruthy()
  })
})
