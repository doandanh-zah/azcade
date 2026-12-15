import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { act, cleanup, fireEvent, render } from '@testing-library/react-native'
import { router } from 'expo-router'
import { afterEach, expect, it, vi } from 'vitest'
import { imageSource } from './catalog'
import { RoundNotice } from './round'
import { mockArt } from './mock-art'
import GameRoute from '@/app/game'
import Home from '@/app/home'
import { AchievementToast } from '@/components/ui/toast'
import { setClient } from '../data/client'
import { createMockClient } from '../data/mock/mock-client'

const params = vi.hoisted(() => ({ slug: 'comet-courier', visit: 'returning' }))
vi.mock('@/components/ui/icon', () => ({ Icon: () => null }))
vi.mock('expo-image', () => ({ Image: () => null }))
vi.mock('expo-router', () => ({
  router: { push: vi.fn(), back: vi.fn(), canGoBack: () => true },
  useFocusEffect: () => undefined,
  useLocalSearchParams: () => params,
  useSitemap: () => ({ children: [{ href: '/device-game' }, { href: '/achievements' }] }),
}))

afterEach(async () => {
  await cleanup()
  setClient(undefined)
  params.slug = 'comet-courier'
  params.visit = 'returning'
  vi.clearAllMocks()
})

it('opens installed game detail and keeps local games out of the earn loop', async () => {
  const client = createMockClient({ latencyMs: 0 })
  setClient(client)
  const cache = new QueryClient()
  const screen = await render(
    <QueryClientProvider client={cache}>
      <Home />
    </QueryClientProvider>,
  )
  await fireEvent.press(await screen.findByLabelText('Comet Courier'))
  expect(router.push).toHaveBeenCalledWith({ pathname: '/game', params: { slug: 'comet-courier' } })
  expect(screen.queryByLabelText('Paper Sky')).toBeNull()
  await client.deviceGames.setEnabled(true)
  await cache.invalidateQueries({ queryKey: ['device-games'] })
  await fireEvent.press(await screen.findByLabelText('Paper Sky'))
  expect(router.push).toHaveBeenLastCalledWith({ pathname: '/device-game', params: { slug: 'mock.device.papersky' } })
})

it('refreshes the player after completing a mock game and unlocking an achievement', async () => {
  const client = createMockClient({ latencyMs: 0 })
  setClient(client)
  const cache = new QueryClient()
  const screen = await render(
    <QueryClientProvider client={cache}>
      <GameRoute />
    </QueryClientProvider>,
  )
  await fireEvent.press(await screen.findByText('Play'))
  await fireEvent.press(await screen.findByText('Finish round'))
  await screen.findByText('+10 paint', {}, { timeout: 4000 })
  expect(cache.getQueryData(['player'])).toMatchObject({ paint: { balance: 255, earnedToday: 55, dailyCap: 100 } })
})

it('displays the cap explanation below the title instead of squeezing it into a reward chip', async () => {
  const message = 'Daily paint cap reached. No paint today.'
  const screen = await render(
    <AchievementToast
      variant="sdkOverlay"
      name="First delivery"
      icon={null}
      reward="Cap reached"
      capReached
      capMessage={message}
    />,
  )
  expect(screen.getByText(message)).toBeTruthy()
  expect(screen.queryByText('Cap reached')).toBeNull()
})

it('hides preinstalled games on the first visit, including opted-in local games', async () => {
  const client = createMockClient({ latencyMs: 0 })
  await client.deviceGames.setEnabled(true)
  setClient(client)
  const cache = new QueryClient()
  cache.setQueryData(['played-games'], [])
  const screen = await render(
    <QueryClientProvider client={cache}>
      <Home />
    </QueryClientProvider>,
  )
  await screen.findByText('Built for Seeker')
  expect(screen.queryByText('Continue playing')).toBeNull()
  expect(screen.queryByLabelText('Paper Sky')).toBeNull()
})

it('returns Home during a delayed poll and leaves the next game free of the old notice', async () => {
  const client = createMockClient({ latencyMs: 0, roundResult: 'pending' })
  setClient(client)
  const cache = new QueryClient()
  params.visit = 'first'
  const submit = vi.spyOn(client, 'submitRoundResult')
  const poll = vi
    .spyOn(client, 'getRoundResult')
    .mockImplementationOnce(async (sessionId) => ({ status: 'pending', sessionId }))
  const home = (
    <QueryClientProvider client={cache}>
      <Home />
    </QueryClientProvider>
  )
  const game = (
    <QueryClientProvider client={cache}>
      <GameRoute />
    </QueryClientProvider>
  )
  const screen = await render(home)
  await screen.findByText('Built for Seeker')
  expect(screen.queryByText('Continue playing')).toBeNull()
  await screen.rerender(game)
  await fireEvent.press(await screen.findByText('Play'))
  await fireEvent.press(await screen.findByText('Finish round'))
  await screen.findByText('Paint pending')
  await fireEvent.press(screen.getByLabelText('Back'))
  expect(router.back).toHaveBeenCalledOnce()
  await screen.rerender(home)
  await screen.findByText('+10 paint')
  await screen.findByLabelText('Paint balance 255')
  expect(screen.getByText('Continue playing')).toBeTruthy()
  expect(submit).toHaveBeenCalledOnce()
  expect(poll).toHaveBeenCalledTimes(2)
  params.slug = 'block-bloom'
  await screen.rerender(game)
  await screen.findByText('Block Bloom')
  expect(screen.queryByText('+10 paint')).toBeNull()
})

it('expires a result after five seconds without navigation', async () => {
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
  try {
    const cache = new QueryClient()
    cache.setQueryData(['round-notice'], {
      owner: 'game',
      kind: 'paintEarned',
      title: '+10 paint',
      body: 'Comet Courier',
    })
    const screen = await render(
      <QueryClientProvider client={cache}>
        <RoundNotice owner="game" />
      </QueryClientProvider>,
    )
    await act(async () => {
      await vi.advanceTimersByTimeAsync(4999)
    })
    expect(screen.getByText('+10 paint')).toBeTruthy()
    await act(async () => {
      await vi.advanceTimersByTimeAsync(1)
    })
    expect(cache.getQueryData(['round-notice'])).toBeNull()
    await act(async () => {
      await vi.advanceTimersByTimeAsync(1)
    })
    expect(screen.queryByText('+10 paint')).toBeNull()
  } finally {
    vi.useRealTimers()
  }
})

it('keeps an empty achievement list closed', async () => {
  const client = createMockClient({ latencyMs: 0 })
  vi.spyOn(client, 'getAchievements').mockResolvedValue([])
  setClient(client)
  const screen = await render(
    <QueryClientProvider client={new QueryClient()}>
      <GameRoute />
    </QueryClientProvider>,
  )
  await fireEvent.press(await screen.findByText('See all'))
  expect(router.push).not.toHaveBeenCalled()
})

it('bundles both approved screenshots, game art and device icons and preserves remote image URLs', async () => {
  const client = createMockClient({ latencyMs: 0 })
  await client.deviceGames.setEnabled(true)
  for (const { icon } of (await client.deviceGames.list()).games) {
    expect(icon.kind === 'mock' && mockArt[icon.key] !== undefined).toBe(true)
  }
  for (const game of await client.getGames()) {
    expect(game.screenshots).toHaveLength(2)
    for (const ref of [game.icon, game.keyArt, ...game.screenshots]) {
      expect(ref.kind === 'mock' && mockArt[ref.key] !== undefined).toBe(true)
    }
  }
  expect(imageSource({ kind: 'url', url: 'https://example.org/art.png' })).toEqual({
    uri: 'https://example.org/art.png',
  })
  expect(imageSource({ kind: 'mock', key: 'unknown' })).toBeUndefined()
})
