import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { act, cleanup, fireEvent, render } from '@testing-library/react-native'
import { router } from 'expo-router'
import { useEffect } from 'react'
import { AccessibilityInfo, Button } from 'react-native'
import { afterEach, expect, it, vi } from 'vitest'
import GameRoute from '@/app/game'
import Home from '@/app/home'
import { AchievementToast } from '@/components/ui/toast'
import { SessionProvider, useSession } from '@/features/auth/session'
import { createApiClient, DEFAULT_API_BASE, setClient } from '../data/client'
import type { CatalogGame } from '../data/stage1-catalog'
import { getApkInstaller, type DiscoveredAzcadeGame } from '@/features/install/apk-installer'
import { imageSource, profileInitial } from './catalog'
import { LobbyScreen } from './lobby-screen'
import { RoundNotice } from './round'
import { publicCatalogFetch } from '@/test/public-catalog'

vi.mock('@/features/data/discovery', () => ({
  useCuratedDiscovery: () => ({ data: undefined, isError: false, refetch: vi.fn() }),
}))

const HASH_A = 'a'.repeat(64)
const HASH_B = 'b'.repeat(64)

function makeCatalogGame(id = 'comet-courier', name = 'Comet Courier'): CatalogGame {
  return {
    id,
    name,
    maker: 'Orbit Studio',
    category: 'action',
    themeKey: 'cometCourier',
    icon: { kind: 'url', url: `https://cdn.azcade.zahdoan.space/${id}/icon.png` },
    keyArt: { kind: 'url', url: `https://cdn.azcade.zahdoan.space/${id}/key.png` },
    screenshots: [
      { kind: 'url', url: `https://cdn.azcade.zahdoan.space/${id}/shot1.png` },
      { kind: 'url', url: `https://cdn.azcade.zahdoan.space/${id}/shot2.png` },
    ],
    description: 'Deliver payloads across low orbit.',
    publishedRevisionId: 'rev-1',
    launch: {
      packageName: `com.azcade.${id.replace(/-/g, '')}`,
      versionName: '1.0.0',
      versionCode: 1,
      sha256: HASH_A,
      signingCertificateSha256: HASH_B,
      destination: { kind: 'azcadeApk', artifactId: `art-${id}`, publishedRevisionId: 'rev-1' },
    },
    rewardEligibility: { eligible: false },
  }
}

const params = vi.hoisted(() => ({ slug: 'comet-courier', visit: 'returning' }))
vi.mock('@/components/ui/icon', () => ({ Icon: () => null }))
vi.mock('@/components/seeker-wallet-provider', () => ({ useSeekerWallet: () => ({}) }))
vi.mock('expo-image', () => ({ Image: () => null }))
// Runs focus effects on mount. blurScreen() runs their cleanups while the screen stays mounted.
const focusCleanups = vi.hoisted(() => new Set<() => void>())
function blurScreen() {
  for (const cleanup of focusCleanups) cleanup()
  focusCleanups.clear()
}
vi.mock('expo-router', () => ({
  router: { push: vi.fn(), back: vi.fn(), canGoBack: () => true },
  useFocusEffect: (effect: () => void | (() => void)) =>
    useEffect(() => {
      const cleanup = effect()
      if (!cleanup) return
      focusCleanups.add(cleanup)
      return () => {
        if (focusCleanups.delete(cleanup)) cleanup()
      }
    }, [effect]),
  useLocalSearchParams: () => params,
  usePathname: () => '/home',
  useSitemap: () => ({ children: [{ href: '/search' }, { href: '/categories' }, { href: '/library' }] }),
}))

afterEach(async () => {
  await cleanup()
  setClient(undefined)
  params.slug = 'comet-courier'
  params.visit = 'returning'
  vi.unstubAllGlobals()
  vi.clearAllMocks()
})

it('renders published catalog games on Home and hides Canvas and Purchase entry points', async () => {
  const catalog = [
    { ...makeCatalogGame('comet-courier', 'Comet Courier'), maker: null },
    makeCatalogGame('block-bloom', 'Block Bloom'),
  ]
  const fetchMock = vi.fn<typeof fetch>(async () => new Response(JSON.stringify(catalog), { status: 200 }))
  setClient(createApiClient({ apiBaseUrl: DEFAULT_API_BASE, fetch: fetchMock }))

  const screen = await render(
    <QueryClientProvider client={new QueryClient()}>
      <Home />
    </QueryClientProvider>,
  )
  await screen.findByText('Comet Courier')
  expect(screen.queryByText('Weekend picks')).toBeNull()
  expect(screen.queryByText('See the game')).toBeNull()
  expect(screen.queryByRole('button', { name: /Watch/ })).toBeNull()
  expect(screen.queryByText('Canvas live')).toBeNull()
  expect(screen.queryByText('Open canvas')).toBeNull()
  expect(screen.queryByText('Top paid')).toBeNull()
  expect(screen.getByRole('button', { name: 'Search' })).toBeTruthy()
  expect(screen.queryByRole('button', { name: 'View game' })).toBeNull()
  await fireEvent.press(screen.getByRole('button', { name: 'Comet Courier' }))
  expect(router.push).toHaveBeenCalledWith({ pathname: '/game', params: { slug: 'comet-courier' } })
  await fireEvent.press(screen.getByRole('link', { name: /Comet Courier/ }))
  expect(router.push).toHaveBeenCalledTimes(2)
  expect(screen.queryByText(/by \[TBD\]/)).toBeNull()
  await fireEvent.press(screen.getByRole('button', { name: 'Install' }))
  expect(router.push).toHaveBeenLastCalledWith({ pathname: '/game', params: { slug: 'comet-courier' } })
  expect(router.push).toHaveBeenCalledTimes(3)
})

it('shows an honest error state on Home when the catalog API returns 404', async () => {
  const fetchMock = vi.fn<typeof fetch>(
    async () => new Response(JSON.stringify({ error: { code: 'NOT_FOUND' } }), { status: 404 }),
  )
  setClient(createApiClient({ apiBaseUrl: DEFAULT_API_BASE, fetch: fetchMock }))

  const screen = await render(
    <QueryClientProvider client={new QueryClient()}>
      <Home />
    </QueryClientProvider>,
  )
  expect(await screen.findByText('Could not load the Store')).toBeTruthy()
  expect(screen.queryByRole('button', { name: /Try again|Retry|Refresh/ })).toBeNull()
  expect(screen.queryByText('Comet Courier')).toBeNull()
})

it('opens a locally tracked game when the live catalog is offline', async () => {
  const installer = getApkInstaller()
  const read = vi.spyOn(installer, 'queryAzcadeGames').mockResolvedValueOnce([
    {
      gameId: 'comet-courier',
      packageName: 'com.azcade.cometcourier',
      name: 'Comet Courier',
      source: 'packageInstaller',
    },
  ])
  const launch = vi.spyOn(installer, 'launchGame').mockResolvedValueOnce(true)
  const fetchMock = vi.fn<typeof fetch>().mockRejectedValue(new TypeError('Network request failed'))
  setClient(createApiClient({ apiBaseUrl: DEFAULT_API_BASE, fetch: fetchMock }))

  try {
    const screen = await render(
      <QueryClientProvider client={new QueryClient()}>
        <Home />
      </QueryClientProvider>,
    )
    expect(await screen.findByText('Available offline')).toBeTruthy()
    expect(screen.getByText('Comet Courier')).toBeTruthy()
    expect(screen.queryByRole('button', { name: 'View game' })).toBeNull()
    await fireEvent.press(screen.getByRole('button', { name: 'Open' }))
    expect(launch).toHaveBeenCalledWith('com.azcade.cometcourier')
  } finally {
    read.mockRestore()
    launch.mockRestore()
  }
})

it.each([false, true])('labels an installed APK Open and launches its package (offline=%s)', async (offline) => {
  const launch = vi.fn()
  const entry = { packageName: 'com.azcade.cometcourier', name: 'Comet Courier', source: 'packageInstaller' as const }
  const screen = await render(
    <LobbyScreen
      offline={offline}
      loading={false}
      failed={false}
      launchError={false}
      refreshing={false}
      local={[{ entry, packageName: entry.packageName }]}
      recentlyPlayed={[]}
      browse={[]}
      launch={launch}
      refresh={vi.fn()}
      navigate={vi.fn()}
      navigateTab={vi.fn()}
    />,
  )
  expect(screen.queryByText('Play')).toBeNull()
  await fireEvent.press(screen.getByRole('button', { name: 'Open' }))
  expect(launch).toHaveBeenCalledExactlyOnceWith(entry.packageName)
})

function SessionControls() {
  const { enter, disconnect } = useSession()
  return (
    <>
      <Button title="TEST SIGN IN" onPress={() => void enter('returning')} />
      <Button title="TEST SIGN OUT" onPress={disconnect} />
    </>
  )
}

async function renderHomeWithSession() {
  const fetchMock = async () => new Response(JSON.stringify([makeCatalogGame()]), { status: 200 })
  setClient(createApiClient({ apiBaseUrl: DEFAULT_API_BASE, fetch: fetchMock }))
  return render(
    <QueryClientProvider client={new QueryClient()}>
      <SessionProvider>
        <Home />
        <SessionControls />
      </SessionProvider>
    </QueryClientProvider>,
  )
}

it('shows the wallet install caption to guests only and claims no orientation or one-handed play', async () => {
  const screen = await renderHomeWithSession()
  expect(await screen.findByText('Action · Wallet required to install')).toBeTruthy()
  expect(screen.queryByText(/Portrait|Landscape|One-handed/)).toBeNull()

  await fireEvent.press(screen.getByText('TEST SIGN IN'))
  expect(screen.queryByText(/Wallet required to install/)).toBeNull()
  expect(screen.getByText('Action')).toBeTruthy()

  await fireEvent.press(screen.getByText('TEST SIGN OUT'))
  expect(await screen.findByText('Action · Wallet required to install')).toBeTruthy()
})

it('holds the wallet install caption until device discovery resolves and omits it for an installed game', async () => {
  let resolve: (games: DiscoveredAzcadeGame[]) => void = () => undefined
  const read = vi
    .spyOn(getApkInstaller(), 'queryAzcadeGames')
    .mockReturnValueOnce(new Promise<DiscoveredAzcadeGame[]>((done) => (resolve = done)))
  try {
    const screen = await renderHomeWithSession()
    expect(await screen.findByText('Comet Courier')).toBeTruthy()
    expect(screen.queryByText(/Wallet required to install/)).toBeNull()
    await act(async () => {
      resolve([{ gameId: 'comet-courier', packageName: 'com.azcade.cometcourier', source: 'packageInstaller' }])
    })
    expect(await screen.findByRole('button', { name: 'Open' })).toBeTruthy()
    expect(screen.queryByText(/Wallet required to install/)).toBeNull()
  } finally {
    read.mockRestore()
  }
})

it('keeps only the category for guests when device discovery fails', async () => {
  const read = vi.spyOn(getApkInstaller(), 'queryAzcadeGames').mockRejectedValue(new Error('Discovery failed'))
  try {
    const screen = await renderHomeWithSession()
    expect(await screen.findByText('Action')).toBeTruthy()
    await vi.waitFor(() => expect(read.mock.settledResults[0]?.type).toBe('rejected'))
    await act(async () => undefined)
    expect(screen.getByText('Action')).toBeTruthy()
    expect(screen.queryByText(/Wallet required to install/)).toBeNull()
    expect(screen.getByRole('button', { name: 'Install' })).toBeTruthy()
  } finally {
    read.mockRestore()
  }
})

it('shows the wallet install caption alone when the game has no known category', async () => {
  const client = createApiClient({
    apiBaseUrl: DEFAULT_API_BASE,
    fetch: async () => new Response(JSON.stringify([makeCatalogGame()]), { status: 200 }),
  })
  const [game] = await client.getGames()
  setClient({ ...client, getGames: async () => [{ ...game, category: 'unlisted' as typeof game.category }] })
  const screen = await render(
    <QueryClientProvider client={new QueryClient()}>
      <Home />
    </QueryClientProvider>,
  )
  expect(await screen.findByText('Wallet required to install')).toBeTruthy()
})

it('renders editorial and Watch controls only when the Lobby receives those slots', async () => {
  const reviewGame = makeCatalogGame('weekend-pick', 'Weekend pick')
  const client = createApiClient({
    apiBaseUrl: DEFAULT_API_BASE,
    fetch: async () => new Response(JSON.stringify([reviewGame]), { status: 200 }),
  })
  const [game] = await client.getGames()
  const watch = vi.fn()
  const open = vi.fn()
  const screen = await render(
    <LobbyScreen
      offline={false}
      loading={false}
      failed={false}
      launchError={false}
      refreshing={false}
      local={[]}
      recentlyPlayed={[]}
      profileInitial="S"
      browse={[game]}
      launch={vi.fn()}
      refresh={vi.fn()}
      navigate={vi.fn()}
      navigateTab={vi.fn()}
      presentation={{
        featured: { preview: { label: 'Watch 15s', watch } },
        weekendPicks: [{ game: { ...game, maker: '[TBD]' }, quote: 'A focused test fixture.' }],
        story: {
          eyebrow: 'Made by Two Lanes',
          title: 'A racetrack made of prints',
          description: 'Test-only editorial copy.',
          artwork: { uri: 'https://cdn.azcade.zahdoan.space/test.jpg' },
          open,
        },
      }}
    />,
  )
  expect(screen.getByText('S')).toBeTruthy()
  expect(screen.getByText('Weekend picks')).toBeTruthy()
  expect(screen.getByText('by Orbit Studio')).toBeTruthy()
  expect(screen.queryByText(/by \[TBD\]/)).toBeNull()
  expect(screen.getByText('A racetrack made of prints')).toBeTruthy()
  await fireEvent.press(screen.getByText('Watch 15s'))
  await fireEvent.press(screen.getByText('See the game'))
  expect(watch).toHaveBeenCalledOnce()
  expect(open).toHaveBeenCalledOnce()
})

it('renders Game detail from stage1 catalog with no Buy or mock price controls', async () => {
  vi.stubGlobal('fetch', publicCatalogFetch)
  const game = makeCatalogGame('comet-courier', 'Comet Courier')
  const fetchMock = vi.fn<typeof fetch>(async (url) => {
    const target = String(url)
    if (target.endsWith('/v1/catalog/games/comet-courier')) return new Response(JSON.stringify(game), { status: 200 })
    if (target.endsWith('/v1/catalog/games')) return new Response(JSON.stringify([game]), { status: 200 })
    return new Response(JSON.stringify({ error: { code: 'NOT_FOUND' } }), { status: 404 })
  })
  setClient(createApiClient({ apiBaseUrl: DEFAULT_API_BASE, fetch: fetchMock }))

  const screen = await render(
    <QueryClientProvider client={new QueryClient()}>
      <GameRoute />
    </QueryClientProvider>,
  )
  expect(await screen.findByText('Comet Courier')).toBeTruthy()
  expect(screen.getByText('Install')).toBeTruthy()
  expect(screen.queryByText('Buy')).toBeNull()
  expect(screen.queryByText(/Price is MOCK/)).toBeNull()
})

it('displays the cap explanation below the title instead of squeezing it into a reward chip', async () => {
  const message = 'Daily $AZC cap reached. No $AZC today.'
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

it('expires a result after five seconds without navigation', async () => {
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
  try {
    const cache = new QueryClient()
    cache.setQueryData(['round-notice'], {
      owner: 'game',
      kind: 'paintEarned',
      title: '+10 $AZC',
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
    expect(screen.getByText('+10 $AZC')).toBeTruthy()
    await act(async () => {
      await vi.advanceTimersByTimeAsync(1)
    })
    expect(cache.getQueryData(['round-notice'])).toBeNull()
    await act(async () => {
      await vi.advanceTimersByTimeAsync(1)
    })
    expect(screen.queryByText('+10 $AZC')).toBeNull()
  } finally {
    vi.useRealTimers()
  }
})

it('resolves remote URL artwork only', () => {
  expect(imageSource({ kind: 'url', url: 'https://example.org/art.png' })).toEqual({
    uri: 'https://example.org/art.png',
  })
  expect(imageSource(undefined)).toBeUndefined()
})

const OPEN_ERROR = 'Could not open this game.'
const announce = vi.spyOn(AccessibilityInfo, 'announceForAccessibility').mockImplementation(() => undefined)

function openErrorAnnouncements() {
  return announce.mock.calls.filter(([text]) => text === OPEN_ERROR).length
}

// Two installed games on the Lobby. Their Opens settle only when the test says so, in press order.
async function renderPendingOpens() {
  const installer = getApkInstaller()
  const settle: ((result: boolean | Error) => void)[] = []
  const query = vi.spyOn(installer, 'queryAzcadeGames').mockResolvedValue([
    { packageName: 'com.azcade.first', name: 'First game', source: 'intentQuery' },
    { packageName: 'com.azcade.second', name: 'Second game', source: 'intentQuery' },
  ])
  const launch = vi.spyOn(installer, 'launchGame').mockImplementation(
    () =>
      new Promise((resolve, reject) => {
        settle.push((result) => (result instanceof Error ? reject(result) : resolve(result)))
      }),
  )
  setClient(createApiClient({ apiBaseUrl: DEFAULT_API_BASE, fetch: async () => new Response('[]', { status: 200 }) }))
  const screen = await render(
    <QueryClientProvider client={new QueryClient()}>
      <Home />
    </QueryClientProvider>,
  )
  await screen.findByText('Second game')
  return {
    screen,
    launch,
    openFirst: () => fireEvent.press(screen.getByRole('button', { name: 'Open' })),
    openSecond: () => fireEvent.press(screen.getByText('Second game')),
    settle: (attempt: number, result: boolean | Error) => act(async () => settle[attempt](result)),
    restore: () => {
      query.mockRestore()
      launch.mockRestore()
    },
  }
}

it.each([false, new Error('Unavailable')])('ignores a late failure of an earlier Lobby Open (%s)', async (failure) => {
  const { screen, launch, openFirst, openSecond, settle, restore } = await renderPendingOpens()
  try {
    await openFirst()
    await openSecond()
    expect(launch.mock.calls).toEqual([['com.azcade.first'], ['com.azcade.second']])
    await settle(1, true)
    await settle(0, failure)
    expect(screen.queryByText(OPEN_ERROR)).toBeNull()
    expect(openErrorAnnouncements()).toBe(0)
  } finally {
    restore()
  }
})

it('keeps the latest Lobby Open failure when an earlier Open succeeds late, and clears it on the next Open', async () => {
  const { screen, openFirst, openSecond, settle, restore } = await renderPendingOpens()
  try {
    await openFirst()
    await openSecond()
    await settle(1, false)
    await settle(0, true)
    const message = screen.getByText(OPEN_ERROR)
    // Announced directly, so the visible text must not announce itself as well.
    expect(message.props.accessibilityLiveRegion).toBeUndefined()
    expect(message.props.accessibilityRole).not.toBe('alert')
    expect(openErrorAnnouncements()).toBe(1)
    await openFirst()
    expect(screen.queryByText(OPEN_ERROR)).toBeNull()
    expect(openErrorAnnouncements()).toBe(1)
  } finally {
    restore()
  }
})

it.each([false, new Error('Unavailable')])('announces two identical Lobby Open failures (%s)', async (failure) => {
  const { screen, launch, openFirst, restore } = await renderPendingOpens()
  // Fails before the cleared message can render, so both updates land in one commit.
  launch.mockImplementation(async () => {
    if (failure) throw failure
    return false
  })
  try {
    await openFirst()
    expect(openErrorAnnouncements()).toBe(1)
    await openFirst()
    expect(launch).toHaveBeenCalledTimes(2)
    expect(screen.getByText(OPEN_ERROR)).toBeTruthy()
    expect(openErrorAnnouncements()).toBe(2)
  } finally {
    restore()
  }
})

it('ignores an Open failure after the Lobby loses focus and reports the next one', async () => {
  const { screen, openFirst, settle, restore } = await renderPendingOpens()
  try {
    await openFirst()
    blurScreen()
    await settle(0, false)
    expect(screen.queryByText(OPEN_ERROR)).toBeNull()
    expect(openErrorAnnouncements()).toBe(0)
    await openFirst()
    await settle(1, false)
    expect(screen.getByText(OPEN_ERROR)).toBeTruthy()
    expect(openErrorAnnouncements()).toBe(1)
  } finally {
    restore()
  }
})

it('keeps all four offline games accessible, separates real recent launches and refreshes on resume', async () => {
  const installer = getApkInstaller()
  const read = vi.spyOn(installer, 'queryAzcadeGames').mockResolvedValue(
    ['One', 'Two', 'Three', 'Four'].map((name, index) => ({
      packageName: 'com.example.' + name.toLowerCase(),
      name,
      source: 'intentQuery' as const,
      recentlyPlayed: index < 2,
    })),
  )
  const fetchMock = vi
    .fn<typeof fetch>()
    .mockRejectedValueOnce(new TypeError('Network request failed'))
    .mockImplementation(async () => new Response('[]', { status: 200 }))
  setClient(createApiClient({ apiBaseUrl: DEFAULT_API_BASE, fetch: fetchMock }))
  const { AppState } = await import('react-native')
  const listen = vi.spyOn(AppState, 'addEventListener')
  try {
    const screen = await render(
      <QueryClientProvider client={new QueryClient()}>
        <Home />
      </QueryClientProvider>,
    )
    expect(await screen.findByText('Available offline')).toBeTruthy()
    expect(screen.getByText('Recently played')).toBeTruthy()
    for (const title of ['One', 'Two', 'Three', 'Four']) expect(screen.getByText(title)).toBeTruthy()
    const calls = [...listen.mock.calls]
    await act(async () => {
      for (const [event, callback] of calls) if (event === 'change') callback('active')
    })
    expect(await screen.findByText('Jump back in')).toBeTruthy()
    expect(fetchMock).toHaveBeenCalledTimes(2)
  } finally {
    read.mockRestore()
    listen.mockRestore()
  }
})

it('bounds automatic active recovery to three attempts per outage', async () => {
  const { AppState } = await import('react-native')
  const previous = AppState.currentState
  AppState.currentState = 'active'
  const schedule = vi.spyOn(globalThis, 'setTimeout')
  const fetchMock = vi.fn<typeof fetch>().mockRejectedValue(new TypeError('Network request failed'))
  setClient(createApiClient({ apiBaseUrl: DEFAULT_API_BASE, fetch: fetchMock }))
  const cache = new QueryClient()
  try {
    await render(
      <QueryClientProvider client={cache}>
        <Home />
      </QueryClientProvider>,
    )
    for (const delay of [5000, 15000, 30000]) {
      await vi.waitFor(() => expect(schedule.mock.calls.some(([, ms]) => ms === delay)).toBe(true))
      const task = schedule.mock.calls.find(([, ms]) => ms === delay)?.[0]
      if (typeof task !== 'function') throw new Error('Missing recovery timer')
      await act(async () => {
        task()
      })
    }
    await vi.waitFor(() => expect(cache.getQueryState(['catalog'])?.errorUpdateCount).toBe(4))
    expect(fetchMock).toHaveBeenCalledTimes(4)
    expect(schedule.mock.calls.filter(([, ms]) => [5000, 15000, 30000].includes(Number(ms)))).toHaveLength(3)
  } finally {
    AppState.currentState = previous
    schedule.mockRestore()
  }
})

it.each([
  ['[TBD]', true, 'S'],
  ['', true, 'S'],
  ['   ', false, 'P'],
  ['[TBD]', false, 'P'],
  ['  zah  ', true, 'Z'],
  ['Éclair', false, 'É'],
] as const)(
  'keeps cached player identity distinct from guest for %s (verified=%s)',
  (displayName, seekerVerified, expected) => {
    const cache = new QueryClient()
    expect(profileInitial(cache)).toBeUndefined()
    cache.setQueryData(['player'], { displayName, seekerVerified })
    expect(profileInitial(cache)).toBe(expected)
    cache.removeQueries({ queryKey: ['player'] })
    expect(profileInitial(cache)).toBeUndefined()
  },
)

it.each([true, false])(
  'keeps the optional curation failure separate from offline mode (offline=%s)',
  async (offline) => {
    const screen = await render(
      <LobbyScreen
        offline={offline}
        curationFailed
        loading={false}
        failed={false}
        launchError={false}
        refreshing={false}
        local={[]}
        recentlyPlayed={[]}
        browse={[]}
        launch={vi.fn()}
        refresh={vi.fn()}
        navigate={vi.fn()}
        navigateTab={vi.fn()}
      />,
    )
    expect(Boolean(screen.queryByText('Could not load curated games. Pull to refresh.'))).toBe(!offline)
  },
)
