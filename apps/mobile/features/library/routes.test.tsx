import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { act, cleanup, fireEvent, render, waitFor, within } from '@testing-library/react-native'
import { router } from 'expo-router'
import { useEffect } from 'react'
import { AccessibilityInfo, StyleSheet, type ViewStyle } from 'react-native'
import { afterEach, expect, it, vi } from 'vitest'
import Categories from '@/app/categories'
import Home from '@/app/home'
import Library from '@/app/library'
import Search from '@/app/search'
import type { CuratedDiscovery } from '@/features/data/discovery'
import type { Publication } from '@/features/data/catalog-release'
import { createApiClient, DEFAULT_API_BASE, getClient, setClient } from '@/features/data/client'
import { getApkInstaller } from '@/features/install/apk-installer'
import type { CatalogGame } from '@/features/data/stage1-catalog'
import { BrowseGame, SearchOtherFormat, SearchQuickSuggestions } from '@/features/store/browse-ui'
import { colors } from '@/theme'
import { LibraryScreen, type LibraryItem } from './library-screen'
import { categoryIcons, deviceIcon } from './shared'

const publications = vi.hoisted(() => ({
  records: {} as Record<string, { publication: Publication; liveVersion: number }>,
  refetch: async () => undefined,
}))
vi.mock('@/features/data/publication-state', () => ({
  useGlobalPublications: () => ({
    observations: publications.records,
    refetch: publications.refetch,
    refreshing: false,
  }),
}))

const curated = vi.hoisted(() => ({ data: undefined as CuratedDiscovery | undefined }))
vi.mock('@/features/data/discovery', () => ({
  useCuratedDiscovery: () => ({ data: curated.data, isError: false, refetch: vi.fn() }),
}))

const HASH_A = 'a'.repeat(64)
const HASH_B = 'b'.repeat(64)

function makeCatalogGame(id: string, name: string, category: CatalogGame['category']): CatalogGame {
  return {
    id,
    name,
    maker: 'Studio',
    category,
    themeKey: 'emberRun',
    icon: { kind: 'url', url: `https://cdn.azcade.zahdoan.space/${id}/icon.png` },
    keyArt: { kind: 'url', url: `https://cdn.azcade.zahdoan.space/${id}/key.png` },
    screenshots: [{ kind: 'url', url: `https://cdn.azcade.zahdoan.space/${id}/shot1.png` }],
    description: `Play ${name}.`,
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

const params = vi.hoisted(() => ({ slug: '', quick: '' }))
vi.mock('@/components/ui/icon', () => ({ Icon: () => null }))
vi.mock('expo-image', () => ({ Image: () => null }))
// Runs focus effects on mount. blurScreen() runs their cleanups while the screen stays mounted.
const focusCleanups = vi.hoisted(() => new Set<() => void>())
function blurScreen() {
  for (const cleanup of focusCleanups) cleanup()
  focusCleanups.clear()
}
vi.mock('expo-router', () => ({
  router: {
    canGoBack: vi.fn(() => false),
    setParams: vi.fn((next) => Object.assign(params, next)),
    push: vi.fn(({ params: next }) => Object.assign(params, next)),
    replace: vi.fn(),
  },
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
}))

afterEach(async () => {
  await cleanup()
  setClient(undefined)
  publications.records = {}
  curated.data = undefined
  params.slug = ''
  params.quick = ''
  vi.clearAllMocks()
})

it('routes from Categories through filtered Search into the selected game', async () => {
  const catalog = [
    makeCatalogGame('block-bloom', 'Block Bloom', 'puzzle'),
    makeCatalogGame('ember-run', 'Ember Run', 'action'),
  ]
  const fetchMock = vi.fn<typeof fetch>(async () => new Response(JSON.stringify(catalog), { status: 200 }))
  setClient(createApiClient({ apiBaseUrl: DEFAULT_API_BASE, fetch: fetchMock }))
  const cache = new QueryClient()
  const screen = await render(
    <QueryClientProvider client={cache}>
      <Categories />
    </QueryClientProvider>,
  )
  await fireEvent.press(await screen.findByText('Action'))
  expect(router.push).toHaveBeenCalledWith({ pathname: '/search', params: { slug: 'action' } })
  await screen.rerender(
    <QueryClientProvider client={cache}>
      <Search />
    </QueryClientProvider>,
  )
  const row = await screen.findByLabelText(/^Ember Run,/)
  expect(screen.queryByText('Block Bloom')).toBeNull()
  await fireEvent.press(within(row).getByRole('link', { name: 'Details for Ember Run' }))
  expect(router.push).toHaveBeenLastCalledWith({ pathname: '/game', params: { slug: 'ember-run' } })
})

it('clears category scope on typing and restores browse after an empty maker search', async () => {
  const catalog = [
    { ...makeCatalogGame('block-bloom', 'Block Bloom', 'puzzle'), maker: 'Bloom Works' },
    { ...makeCatalogGame('ember-run', 'Ember Run', 'action'), maker: null },
  ]
  setClient(
    createApiClient({
      apiBaseUrl: DEFAULT_API_BASE,
      fetch: async () => new Response(JSON.stringify(catalog), { status: 200 }),
    }),
  )
  params.slug = 'action'
  const cache = new QueryClient()
  const search = (
    <QueryClientProvider client={cache}>
      <Search />
    </QueryClientProvider>
  )
  const screen = await render(search)
  expect(await screen.findByText('Ember Run')).toBeTruthy()
  expect(screen.getByPlaceholderText('Action')).toBeTruthy()
  await fireEvent.changeText(screen.getByLabelText('Search games'), 'Bloom Works')
  expect(router.setParams).toHaveBeenCalledWith({ slug: '' })
  expect(await screen.findByText('Block Bloom')).toBeTruthy()
  expect(screen.queryByRole('tab', { name: 'Play in AZCADE' })).toBeNull()
  await fireEvent.changeText(screen.getByLabelText('Search games'), 'tbd')
  expect(await screen.findByText('No results')).toBeTruthy()
  await fireEvent.press(screen.getByLabelText('Clear search'))
  expect(await screen.findByText('Suggested')).toBeTruthy()
})

it.each(['installed', 'pending', 'failed'])(
  'does not claim a download is needed when device discovery is %s',
  async (state) => {
    const catalog = [
      {
        ...makeCatalogGame('qa-4', 'QA 4', 'action'),
        launch: undefined,
        publishedRevisionId: undefined,
        rewardEligibility: undefined,
        price: { kind: 'free' },
        owned: true,
        azcPerRound: null,
      },
    ]
    setClient(
      createApiClient({
        apiBaseUrl: DEFAULT_API_BASE,
        fetch: async () => new Response(JSON.stringify(catalog), { status: 200 }),
      }),
    )
    const query = vi.spyOn(getApkInstaller(), 'queryAzcadeGames')
    if (state === 'failed') query.mockRejectedValue(new Error('Unavailable'))
    else if (state === 'pending') query.mockImplementation(() => new Promise(() => {}))
    else
      query.mockResolvedValue([{ gameId: 'qa-4', packageName: 'com.azcade.qa.fixture4', source: 'packageInstaller' }])
    try {
      const screen = await render(
        <QueryClientProvider client={new QueryClient()}>
          <Search />
        </QueryClientProvider>,
      )
      await fireEvent.changeText(screen.getByLabelText('Search games'), 'QA 4')
      expect(await screen.findByText('QA 4')).toBeTruthy()
      if (state === 'installed') expect(await screen.findByLabelText('Open QA 4')).toBeTruthy()
      expect(screen.queryByRole('tab', { name: 'Play in AZCADE' })).toBeNull()
      expect(screen.queryByText(/needs a download/)).toBeNull()
    } finally {
      query.mockRestore()
    }
  },
)

it('clears category-only results without requiring a typed search', async () => {
  const catalog = [makeCatalogGame('ember-run', 'Ember Run', 'action')]
  setClient(
    createApiClient({
      apiBaseUrl: DEFAULT_API_BASE,
      fetch: async () => new Response(JSON.stringify(catalog), { status: 200 }),
    }),
  )
  params.slug = 'puzzle'
  const cache = new QueryClient()
  const search = () => (
    <QueryClientProvider client={cache}>
      <Search />
    </QueryClientProvider>
  )
  const screen = await render(search())
  expect(await screen.findByText('No results')).toBeTruthy()
  await fireEvent.press(screen.getByLabelText('Clear search'))
  await screen.rerender(search())
  expect(await screen.findByText('Suggested')).toBeTruthy()
  expect(screen.getByText('Ember Run')).toBeTruthy()
  expect(screen.queryByLabelText('Clear search')).toBeNull()
})

it('does not render a byline for a null maker in Discover', async () => {
  const catalog = {
    ...makeCatalogGame('block-bloom', 'Block Bloom', 'puzzle'),
    maker: null,
    launch: undefined,
    publishedRevisionId: undefined,
    rewardEligibility: undefined,
    price: { kind: 'free' },
    owned: true,
    azcPerRound: null,
  }
  setClient(
    createApiClient({
      apiBaseUrl: DEFAULT_API_BASE,
      fetch: vi.fn<typeof fetch>(async () => new Response(JSON.stringify([catalog]), { status: 200 })),
    }),
  )
  const screen = await render(
    <QueryClientProvider client={new QueryClient()}>
      <Categories />
    </QueryClientProvider>,
  )
  expect(await screen.findByText('Block Bloom')).toBeTruthy()
  expect(screen.queryByText(/by \[TBD\]/)).toBeNull()
  expect(screen.queryByText('One hand')).toBeNull()
  expect(screen.queryByRole('tab', { name: 'Play in AZCADE' })).toBeNull()
})

it('uses real catalog titles in Search and returns to browse after clearing the query', async () => {
  const catalog = [
    makeCatalogGame('block-bloom', 'Block Bloom', 'puzzle'),
    makeCatalogGame('ember-run', 'Ember Run', 'action'),
  ]
  setClient(
    createApiClient({
      apiBaseUrl: DEFAULT_API_BASE,
      fetch: vi.fn<typeof fetch>(async () => new Response(JSON.stringify(catalog), { status: 200 })),
    }),
  )
  const screen = await render(
    <QueryClientProvider client={new QueryClient()}>
      <Search />
    </QueryClientProvider>,
  )
  expect(await screen.findByText('Suggested')).toBeTruthy()
  expect(await screen.findByText('Browse Categories')).toBeTruthy()
  expect(screen.queryByText('play in AZCADE, no install')).toBeNull()
  expect(screen.queryByText('cozy puzzle')).toBeNull()
  await fireEvent.changeText(screen.getByLabelText('Search games'), 'ember')
  expect(await screen.findByLabelText(/^Ember Run,/)).toBeTruthy()
  expect(screen.queryByLabelText(/^Block Bloom,/)).toBeNull()
  expect(screen.queryByText('Suggested')).toBeNull()
  expect(screen.queryByText('Plays offline')).toBeNull()
  expect(screen.queryByText('Your progress')).toBeNull()
  await fireEvent.press(screen.getByRole('button', { name: 'Clear search' }))
  expect(await screen.findByLabelText(/^Block Bloom,/)).toBeTruthy()
  expect(screen.getByText('Suggested')).toBeTruthy()
})

it('renders supplied result and other-format states separately from live search data', async () => {
  const catalog = [makeCatalogGame('block-bloom', 'Block Bloom', 'puzzle')]
  setClient(
    createApiClient({
      apiBaseUrl: DEFAULT_API_BASE,
      fetch: vi.fn<typeof fetch>(async () => new Response(JSON.stringify(catalog), { status: 200 })),
    }),
  )
  const [game] = await getClient().getGames()
  const showAll = vi.fn()
  const openProgress = vi.fn()
  const screen = await render(
    <QueryClientProvider client={new QueryClient()}>
      <BrowseGame
        game={game}
        result
        presentation={{
          offline: true,
          tags: ['Portrait'],
          progress: { elapsed: '4 h played', completed: 2, total: 5, open: openProgress },
        }}
      />
      <SearchOtherFormat game={game} showAll={showAll} />
      <SearchQuickSuggestions />
    </QueryClientProvider>,
  )
  expect(screen.getByText('Plays offline')).toBeTruthy()
  expect(screen.getByRole('link', { name: 'cozy puzzle', disabled: true })).toBeTruthy()
  expect(screen.getByText('2 of 5')).toBeTruthy()
  await fireEvent.press(screen.getByText('Your progress'))
  expect(openProgress).toHaveBeenCalledOnce()
  await fireEvent.press(screen.getByRole('button', { name: 'Show All Formats' }))
  expect(showAll).toHaveBeenCalledOnce()
})

it('shows clean empty states in Library when no games are installed yet', async () => {
  const fetchMock = vi.fn<typeof fetch>(async () => new Response('[]', { status: 200 }))
  const client = createApiClient({ apiBaseUrl: DEFAULT_API_BASE, fetch: fetchMock })
  setClient(client)
  const screen = await render(
    <QueryClientProvider client={new QueryClient()}>
      <Library />
    </QueryClientProvider>,
  )
  expect(await screen.findByText('No games installed yet.')).toBeTruthy()
  expect(screen.queryByText('More games')).toBeNull()
  expect(screen.queryByText('Grid')).toBeNull()
  expect(screen.queryByRole('tab', { name: 'On This Device' })).toBeNull()
  expect(screen.getByRole('link', { name: 'Manage' })).toBeTruthy()
  await fireEvent.press(screen.getByRole('link', { name: 'Discover games' }))
  expect(router.replace).toHaveBeenCalledWith('/categories')
})

it('shows and opens an SDK-visible game when the public catalog is empty', async () => {
  setClient(
    createApiClient({
      apiBaseUrl: DEFAULT_API_BASE,
      fetch: vi.fn<typeof fetch>(async () => new Response('[]', { status: 200 })),
    }),
  )
  const installer = getApkInstaller()
  const query = vi
    .spyOn(installer, 'queryAzcadeGames')
    .mockResolvedValue([{ packageName: 'com.azcade.local', name: 'Local game', source: 'intentQuery' }])
  const launch = vi.spyOn(installer, 'launchGame').mockResolvedValue(true)
  try {
    const screen = await render(
      <QueryClientProvider client={new QueryClient()}>
        <Library />
      </QueryClientProvider>,
    )
    expect(await screen.findByText('Local game')).toBeTruthy()
    expect(screen.queryByText('Recently played')).toBeNull()
    expect(screen.queryByText(/^Updates/)).toBeNull()
    await fireEvent.press(screen.getByRole('button', { name: 'List' }))
    expect(screen.getByText('All games')).toBeTruthy()
    await fireEvent.press(screen.getByRole('button', { name: 'Open' }))
    expect(launch).toHaveBeenCalledWith('com.azcade.local')
  } finally {
    query.mockRestore()
    launch.mockRestore()
  }
})

const announce = vi.spyOn(AccessibilityInfo, 'announceForAccessibility').mockImplementation(() => undefined)

function announcements(message: string) {
  return announce.mock.calls.filter(([text]) => text === message).length
}

async function renderLibrary() {
  setClient(
    createApiClient({
      apiBaseUrl: DEFAULT_API_BASE,
      fetch: vi.fn<typeof fetch>(async () => new Response('[]', { status: 200 })),
    }),
  )
  return render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <Library />
    </QueryClientProvider>,
  )
}

it('shows and announces loading once while installed games are pending', async () => {
  const query = vi.spyOn(getApkInstaller(), 'queryAzcadeGames').mockImplementation(() => new Promise(() => {}))
  try {
    const screen = await renderLibrary()
    const message = screen.getByText('Loading games…')
    expect(message.props.accessibilityLiveRegion).toBeUndefined()
    expect(announcements('Loading games…')).toBe(1)
    expect(screen.queryByText('No games installed yet.')).toBeNull()
  } finally {
    query.mockRestore()
  }
})

it('shows a load error apart from an empty Library and recovers with pull to refresh', async () => {
  const query = vi.spyOn(getApkInstaller(), 'queryAzcadeGames').mockRejectedValue(new Error('Unavailable'))
  try {
    const screen = await renderLibrary()
    const message = await screen.findByText('Could not load installed games')
    expect(message.props.accessibilityLiveRegion).toBeUndefined()
    expect(message.props.accessibilityRole).not.toBe('alert')
    expect(announcements('Could not load installed games')).toBe(1)
    expect(screen.queryByText('Loading games…')).toBeNull()
    expect(screen.queryByText('No games installed yet.')).toBeNull()
    query.mockResolvedValue([{ packageName: 'com.azcade.local', name: 'Local game', source: 'intentQuery' }])
    await act(async () => {
      screen.container.queryAll((node) => typeof node.props.onRefresh === 'function')[0].props.onRefresh()
    })
    expect(await screen.findByText('Local game')).toBeTruthy()
    expect(screen.queryByText('Could not load installed games')).toBeNull()
  } finally {
    query.mockRestore()
  }
})

it.each(['returns false', 'throws'])(
  'keeps games visible when Open %s and clears on the next Open',
  async (failure) => {
    const installer = getApkInstaller()
    const query = vi
      .spyOn(installer, 'queryAzcadeGames')
      .mockResolvedValue([{ packageName: 'com.azcade.local', name: 'Local game', source: 'intentQuery' }])
    const launch = vi.spyOn(installer, 'launchGame')
    if (failure === 'throws') launch.mockRejectedValueOnce(new Error('Unavailable'))
    else launch.mockResolvedValueOnce(false)
    try {
      const screen = await renderLibrary()
      await fireEvent.press(await screen.findByRole('button', { name: 'Open' }))
      const message = await screen.findByText('Could not open this game.')
      expect(message.props.accessibilityLiveRegion).toBeUndefined()
      expect(message.props.accessibilityRole).not.toBe('alert')
      expect(announcements('Could not open this game.')).toBe(1)
      expect(screen.getByText('Local game')).toBeTruthy()
      // The next launch stays unresolved, so the message must clear on the press itself.
      launch.mockImplementationOnce(() => new Promise(() => {}))
      await fireEvent.press(screen.getByRole('button', { name: 'Open' }))
      expect(launch).toHaveBeenCalledTimes(2)
      expect(screen.queryByText('Could not open this game.')).toBeNull()
      expect(screen.getByText('Local game')).toBeTruthy()
      expect(announcements('Could not open this game.')).toBe(1)
    } finally {
      query.mockRestore()
      launch.mockRestore()
    }
  },
)

const OPEN_ERROR = 'Could not open this game.'

// Two installed games whose Opens settle only when the test says so, in press order.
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
  const screen = await renderLibrary()
  await screen.findByText('First game')
  return {
    screen,
    open: (index: number) => fireEvent.press(screen.getAllByRole('button', { name: 'Open' })[index]),
    settle: (attempt: number, result: boolean | Error) => act(async () => settle[attempt](result)),
    restore: () => {
      query.mockRestore()
      launch.mockRestore()
    },
  }
}

it.each([false, new Error('Unavailable')])('ignores a late failure of an earlier Open (%s)', async (failure) => {
  const { screen, open, settle, restore } = await renderPendingOpens()
  try {
    await open(0)
    await open(1)
    await settle(1, true)
    await settle(0, failure)
    expect(screen.queryByText(OPEN_ERROR)).toBeNull()
    expect(announcements(OPEN_ERROR)).toBe(0)
  } finally {
    restore()
  }
})

it('keeps the latest Open failure when an earlier Open succeeds late', async () => {
  const { screen, open, settle, restore } = await renderPendingOpens()
  try {
    await open(0)
    await open(1)
    await settle(1, false)
    await settle(0, true)
    expect(screen.getByText(OPEN_ERROR)).toBeTruthy()
    expect(announcements(OPEN_ERROR)).toBe(1)
  } finally {
    restore()
  }
})

it.each([false, new Error('Unavailable')])('announces two identical Open failures in a row (%s)', async (failure) => {
  const { screen, open, restore } = await renderPendingOpens()
  // Fails before the cleared message can render, so both updates land in one commit.
  const launch = vi.spyOn(getApkInstaller(), 'launchGame').mockImplementation(async () => {
    if (failure) throw failure
    return false
  })
  try {
    await open(0)
    expect(announcements(OPEN_ERROR)).toBe(1)
    await open(0)
    expect(launch).toHaveBeenCalledTimes(2)
    expect(screen.getByText(OPEN_ERROR)).toBeTruthy()
    expect(announcements(OPEN_ERROR)).toBe(2)
  } finally {
    restore()
  }
})

it('ignores an Open failure after the Library loses focus and reports the next one', async () => {
  const { screen, open, settle, restore } = await renderPendingOpens()
  try {
    await open(0)
    blurScreen()
    await settle(0, false)
    expect(screen.queryByText(OPEN_ERROR)).toBeNull()
    expect(announcements(OPEN_ERROR)).toBe(0)
    await open(0)
    await settle(1, false)
    expect(screen.getByText(OPEN_ERROR)).toBeTruthy()
    expect(announcements(OPEN_ERROR)).toBe(1)
  } finally {
    restore()
  }
})

it('retains an art and title destination when Android has no package name yet', async () => {
  const client = createApiClient({
    apiBaseUrl: DEFAULT_API_BASE,
    fetch: vi.fn<typeof fetch>(
      async () =>
        new Response(
          JSON.stringify([
            {
              ...makeCatalogGame('block-bloom', 'Block Bloom', 'puzzle'),
              launch: undefined,
              price: { kind: 'free' },
              owned: true,
            },
          ]),
          { status: 200 },
        ),
    ),
  })
  setClient(client)
  const installed = vi
    .spyOn(getApkInstaller(), 'queryAzcadeGames')
    .mockResolvedValue([{ gameId: 'block-bloom', source: 'packageInstaller' }])
  try {
    const screen = await render(
      <QueryClientProvider client={new QueryClient()}>
        <Library />
      </QueryClientProvider>,
    )
    expect(screen.queryByRole('button', { name: 'View' })).toBeNull()
    await fireEvent.press(await screen.findByRole('link', { name: 'Block Bloom' }))
    expect(router.push).toHaveBeenLastCalledWith({ pathname: '/game', params: { slug: 'block-bloom' } })
  } finally {
    installed.mockRestore()
  }
})

it('renders the update and recent variants only from supplied verified presentation data', async () => {
  const open = vi.fn()
  const update = vi.fn()
  const selectLayout = vi.fn()
  const game: LibraryItem = {
    id: 'local',
    name: 'Local game',
    meta: '41 min · 1/6',
    action: { label: 'Open', run: open },
  }
  const updateRow: LibraryItem = { ...game, hasUpdate: true, action: { label: 'Update', run: update } }
  const props = {
    tab: 'azcade' as const,
    rows: [game],
    recent: [game],
    updates: [updateRow],
    selectLayout,
    selectTab: vi.fn(),
    goTo: vi.fn(),
    goToProfile: vi.fn(),
  }
  const screen = await render(<LibraryScreen layout="grid" {...props} />)
  expect(screen.getByText('Recently played')).toBeTruthy()
  expect(screen.getByText('41 min · 1/6')).toBeTruthy()
  expect(screen.getByText('1')).toBeTruthy()
  await fireEvent.press(screen.getByText('Updates · 1'))
  expect(selectLayout).toHaveBeenCalledWith('updates')
  await screen.rerender(<LibraryScreen layout="updates" {...props} />)
  expect(screen.getByText('Update ready')).toBeTruthy()
  await fireEvent.press(screen.getByRole('button', { name: 'Update' }))
  expect(update).toHaveBeenCalledOnce()
  await screen.rerender(<LibraryScreen layout="grid" {...props} tab="device" rows={[]} />)
  expect(screen.getByText('Not from AZCADE')).toBeTruthy()
  expect(screen.queryByText('Update ready')).toBeNull()
})

it('never triggers remote art requests for device games and keeps empty category tints distinct', async () => {
  const catalog = [makeCatalogGame('ember-run', 'Ember Run', 'action')]
  const fetchMock = vi.fn<typeof fetch>(async () => new Response(JSON.stringify(catalog), { status: 200 }))
  const client = createApiClient({ apiBaseUrl: DEFAULT_API_BASE, fetch: fetchMock })
  await client.deviceGames.setEnabled(true)
  expect(await client.deviceGames.list()).toEqual({ enabled: true, games: [] })
  expect(
    deviceIcon({
      packageName: 'com.example.local',
      name: 'Local',
      icon: { kind: 'url', url: 'https://example.org/icon.png' },
      earnsPaint: false,
    }),
  ).toBeUndefined()
  const [back, front] = categoryIcons(await client.getGames(), 'sports')
  expect(back.colors.base).toBe(colors.category.sports.cardTop)
  expect(front.colors.base).toBe(colors.category.sports.card)
})

it('shows each recently launched game once and keeps List available with no other installs', async () => {
  const client = createApiClient({
    apiBaseUrl: DEFAULT_API_BASE,
    fetch: vi.fn<typeof fetch>(async () => new Response('[]', { status: 200 })),
  })
  setClient(client)
  const query = vi
    .spyOn(getApkInstaller(), 'queryAzcadeGames')
    .mockResolvedValue([
      { packageName: 'com.azcade.local', name: 'Local game', source: 'intentQuery', recentlyPlayed: true },
    ])
  try {
    const screen = await render(
      <QueryClientProvider client={new QueryClient()}>
        <Library />
      </QueryClientProvider>,
    )
    expect(await screen.findByText('Recently played')).toBeTruthy()
    expect(screen.queryByText('More games')).toBeNull()
    expect(screen.getByText('Local game')).toBeTruthy()
    await fireEvent.press(screen.getByRole('button', { name: 'List' }))
    expect(screen.queryByText('Recently played')).toBeNull()
    expect(screen.getByText('Local game')).toBeTruthy()
  } finally {
    query.mockRestore()
  }
})

it('browses the APK catalog once without offering unavailable formats or empty categories', async () => {
  const fetchMock = vi.fn<typeof fetch>(
    async () => new Response(JSON.stringify([makeCatalogGame('ember-run', 'Ember Run', 'action')]), { status: 200 }),
  )
  setClient(createApiClient({ apiBaseUrl: DEFAULT_API_BASE, fetch: fetchMock }))
  const screen = await render(
    <QueryClientProvider client={new QueryClient()}>
      <Categories />
    </QueryClientProvider>,
  )
  expect(await screen.findByText('Ember Run')).toBeTruthy()
  expect(screen.queryByText('Play in AZCADE')).toBeNull()
  expect(screen.queryByText('One hand')).toBeNull()
  expect(screen.getByText('Action')).toBeTruthy()
  expect(screen.queryByText('Puzzle')).toBeNull()
  expect(fetchMock).toHaveBeenCalledOnce()
})

it('recovers from a failed catalog request without a separate category request', async () => {
  const fetchMock = vi
    .fn<typeof fetch>()
    .mockRejectedValueOnce(new Error('Network'))
    .mockResolvedValue(
      new Response(JSON.stringify([makeCatalogGame('ember-run', 'Ember Run', 'action')]), { status: 200 }),
    )
  setClient(createApiClient({ apiBaseUrl: DEFAULT_API_BASE, fetch: fetchMock }))
  const screen = await render(
    <QueryClientProvider client={new QueryClient()}>
      <Search />
    </QueryClientProvider>,
  )
  expect(await screen.findByText('Could not load games.')).toBeTruthy()
  await fireEvent.press(screen.getByRole('button', { name: 'Try again' }))
  expect(await screen.findByText('Suggested')).toBeTruthy()
  expect(screen.getByText('Action')).toBeTruthy()
  expect(fetchMock).toHaveBeenCalledTimes(2)
  await fireEvent.press(screen.getByRole('button', { name: 'Back' }))
  expect(router.replace).toHaveBeenCalledWith('/categories')
})

it.each([true, false])(
  'retains Open with a cold tombstone or absent constructor record (withdrawn=%s)',
  async (withdrawn) => {
    const slug = withdrawn ? 'known-slug' : 'constructor'
    setClient(createApiClient({ apiBaseUrl: DEFAULT_API_BASE, fetch: vi.fn().mockResolvedValue(new Response('[]')) }))
    if (withdrawn)
      publications.records[slug] = {
        liveVersion: 0,
        publication: {
          slug: 'known-slug',
          gameId: '11111111-1111-4111-8111-111111111111',
          publicationVersion: 2,
          state: 'withdrawn',
          changedAt: '2026-12-31T00:00:00Z',
          release: null,
          withdrawal: { effectiveAt: '2026-12-31T00:00:00Z', reasonCode: 'publisherWithdrawn' },
        },
      }
    const installer = getApkInstaller()
    const query = vi
      .spyOn(installer, 'queryAzcadeGames')
      .mockResolvedValue([
        { gameId: slug, packageName: 'com.azcade.local', name: 'Local game', source: 'packageInstaller' },
      ])
    const launch = vi.spyOn(installer, 'launchGame').mockResolvedValue(true)
    try {
      const screen = await render(
        <QueryClientProvider client={new QueryClient()}>
          <Library />
        </QueryClientProvider>,
      )
      if (withdrawn) await screen.findByText('No longer on AZCADE')
      else {
        await screen.findByText('Local game')
        expect(screen.queryByText('No longer on AZCADE')).toBeNull()
      }
      expect(screen.queryByText(/^Updates/)).toBeNull()
      await fireEvent.press(screen.getByRole('button', { name: 'Open' }))
      expect(launch).toHaveBeenCalledWith('com.azcade.local')
    } finally {
      query.mockRestore()
      launch.mockRestore()
    }
  },
)

it('renders approved collections without duplicating the generic catalog group', async () => {
  const catalog = [makeCatalogGame('ember-run', 'Ember Run', 'action')]
  setClient(
    createApiClient({
      apiBaseUrl: DEFAULT_API_BASE,
      fetch: vi.fn().mockResolvedValue(new Response(JSON.stringify(catalog))),
    }),
  )
  curated.data = {
    snapshotId: 'curated',
    asOf: '2026-12-31T00:00:00Z',
    availability: 'available',
    collections: [
      {
        id: 'picks',
        kind: 'editorial',
        title: 'Approved selection',
        summary: null,
        artwork: null,
        gameSlugs: ['ember-run'],
        startsAt: null,
        endsAt: null,
        updatedAt: null,
      },
    ],
    stories: [],
    preferenceVocabulary: { version: 1, ids: ['quick-runs', 'slow-cozy', 'puzzles', 'racing', 'tactics'] },
  }
  const screen = await render(
    <QueryClientProvider client={new QueryClient()}>
      <Categories />
    </QueryClientProvider>,
  )
  await screen.findByText('Approved selection')
  expect(screen.getAllByText('Ember Run')).toHaveLength(1)
})

type RenderedNode = ReturnType<Awaited<ReturnType<typeof render>>['getByText']>

// The divider is a top border on the section that holds the heading.
function hasDividerAbove(heading: RenderedNode) {
  for (let node = heading.parent; node && node.props.accessibilityRole !== 'tablist'; node = node.parent) {
    if ((StyleSheet.flatten(node.props.style) as ViewStyle | undefined)?.borderTopWidth) return true
  }
  return false
}

function collection(id: string, title: string, gameSlugs: string[]) {
  return {
    id,
    kind: 'editorial' as const,
    title,
    summary: null,
    artwork: null,
    gameSlugs,
    startsAt: null,
    endsAt: null,
    updatedAt: null,
  }
}

async function renderDiscover(collections: ReturnType<typeof collection>[], cache = new QueryClient()) {
  curated.data = {
    snapshotId: 'curated',
    asOf: '2026-12-31T00:00:00Z',
    availability: 'available',
    collections,
    stories: [],
    preferenceVocabulary: { version: 1, ids: ['quick-runs', 'slow-cozy', 'puzzles', 'racing', 'tactics'] },
  }
  const catalog = [
    makeCatalogGame('ember-run', 'Ember Run', 'action'),
    makeCatalogGame('block-bloom', 'Block Bloom', 'puzzle'),
  ]
  const fetchMock = vi.fn<typeof fetch>(async () => new Response(JSON.stringify(catalog)))
  setClient(createApiClient({ apiBaseUrl: DEFAULT_API_BASE, fetch: fetchMock }))
  const screen = await render(
    <QueryClientProvider client={cache}>
      <Categories />
    </QueryClientProvider>,
  )
  await screen.findByText('Browse by category')
  return { screen, fetchMock }
}

it('divides visible Discover collections and skips a collection with no published game', async () => {
  const { screen } = await renderDiscover([
    collection('hidden', 'Hidden picks', ['not-published']),
    collection('first', 'First picks', ['ember-run']),
    collection('second', 'Second picks', ['block-bloom']),
  ])
  expect(screen.queryByText('Hidden picks')).toBeNull()
  expect(hasDividerAbove(screen.getByText('First picks'))).toBe(false)
  expect(hasDividerAbove(screen.getByText('Second picks'))).toBe(true)
  expect(hasDividerAbove(screen.getByText('Browse by category'))).toBe(true)
})

it('divides the Discover game list from categories when there are no collections', async () => {
  const { screen } = await renderDiscover([])
  expect(hasDividerAbove(screen.getByText('Ember Run'))).toBe(false)
  expect(hasDividerAbove(screen.getByText('Browse by category'))).toBe(true)
})

it('drops the Discover category divider when a failed refresh hides the games above it', async () => {
  const cache = new QueryClient()
  const { screen, fetchMock } = await renderDiscover([collection('first', 'First picks', ['ember-run'])], cache)
  fetchMock.mockImplementation(async () => new Response('{}', { status: 500 }))
  await act(async () => {
    await cache.refetchQueries({ queryKey: ['catalog'] })
  })
  await waitFor(() => expect(screen.queryByText('First picks')).toBeNull())
  expect(hasDividerAbove(screen.getByText('Browse by category'))).toBe(false)
})

it('divides Library sections only when Recently played and More games are both visible', async () => {
  const recent: LibraryItem = { id: 'recent', name: 'Recent game' }
  const other: LibraryItem = { id: 'other', name: 'Other game' }
  const props = {
    tab: 'azcade' as const,
    selectLayout: vi.fn(),
    selectTab: vi.fn(),
    goTo: vi.fn(),
    goToProfile: vi.fn(),
  }
  const screen = await render(<LibraryScreen {...props} layout="grid" rows={[recent, other]} recent={[recent]} />)
  expect(hasDividerAbove(screen.getByText('Recently played'))).toBe(false)
  expect(hasDividerAbove(screen.getByText('More games'))).toBe(true)

  await screen.rerender(<LibraryScreen {...props} layout="list" rows={[recent, other]} recent={[recent]} />)
  expect(hasDividerAbove(screen.getByText('All games'))).toBe(false)
  await screen.rerender(<LibraryScreen {...props} layout="grid" rows={[recent, other]} />)
  expect(hasDividerAbove(screen.getByText('More games'))).toBe(false)
  await screen.rerender(<LibraryScreen {...props} layout="grid" rows={[recent]} recent={[recent]} />)
  expect(screen.queryByText('More games')).toBeNull()
  expect(hasDividerAbove(screen.getByText('Recently played'))).toBe(false)
})

it('draws the same tab bar over the bottom inset on Lobby, Discover and Library', async () => {
  setClient(createApiClient({ apiBaseUrl: DEFAULT_API_BASE, fetch: async () => new Response('[]', { status: 200 }) }))
  const query = vi.spyOn(getApkInstaller(), 'queryAzcadeGames').mockResolvedValue([])
  const bars: unknown[] = []
  try {
    for (const [name, Screen] of [
      ['Lobby', Home],
      ['Discover', Categories],
      ['Library', Library],
    ] as const) {
      const screen = await render(
        <QueryClientProvider client={new QueryClient()}>
          <Screen />
        </QueryClientProvider>,
      )
      const tab = screen.getByRole('tab', { name, selected: true })
      expect(screen.getAllByRole('tab', { selected: true })).toHaveLength(1)
      // The safe area that wraps the bar paints the system inset, so its background and top line matter.
      const surface = tab.parent?.parent
      const [indicator] = tab.children
      bars.push({
        surfaceEdges: surface?.props.edges,
        surface: StyleSheet.flatten(surface?.props.style),
        pageEdges: surface?.parent?.props.edges,
        indicator: typeof indicator === 'string' ? indicator : StyleSheet.flatten(indicator?.props.style),
      })
      await cleanup()
    }
  } finally {
    query.mockRestore()
  }
  const [lobby, discover, library] = bars
  expect(lobby).toMatchObject({
    pageEdges: ['top', 'left', 'right'],
    surfaceEdges: ['bottom'],
    surface: { backgroundColor: colors.mobileLean.panel, borderTopColor: colors.mobileLobby.line },
  })
  expect(discover).toEqual(lobby)
  expect(library).toEqual(lobby)
})
