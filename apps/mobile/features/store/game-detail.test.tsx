import { Share, StyleSheet } from 'react-native'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { act, cleanup, fireEvent, render, waitFor, within } from '@testing-library/react-native'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import GameScreen, { GameDetail } from '@/app/game'
import type { GamePresentation } from './game-detail-presentation'
import type { Publication } from '@/features/data/catalog-release'
import { ClientError } from '@/features/data/client-error'
import { createApiClient, DEFAULT_API_BASE, getClient, setClient } from '@/features/data/client'
import { observePublication } from '@/features/data/publication-state'
import { spacing } from '@/theme'

const permission = vi.hoisted(() => ({ continue: undefined as (() => void) | undefined }))
vi.mock('@/features/install/install-permission-sheet', async (importOriginal) => {
  const original = await importOriginal<typeof import('@/features/install/install-permission-sheet')>()
  const { createElement } = await import('react')
  return {
    InstallPermissionSheet: (
      props: import('@/features/install/install-permission-sheet').InstallPermissionSheetProps,
    ) => {
      permission.continue = props.onContinue
      return createElement(original.InstallPermissionSheet, props)
    },
  }
})
const providers = vi.hoisted(() => ({ details: vi.fn(), release: vi.fn() }))
vi.mock('@/features/data/game-providers', () => ({ getGameProviders: () => providers }))
const { installer } = vi.hoisted(() => ({
  installer: {
    installed: false,
    installedByLobby: false,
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
  useFocusEffect: () => undefined,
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
const removedBody =
  'This game was removed from the catalog. Your installed copy still opens, but it will not get updates.'
const publication = (publicationVersion: number, state: 'live' | 'withdrawn') => ({
  slug: 'real-game',
  gameId: '09b6123a-9c0e-4798-ba37-da60377de2ad',
  publicationVersion,
  state,
  release: null,
  withdrawal: state === 'live' ? null : { effectiveAt: '2026-12-31T00:00:00Z', reasonCode: 'publisherWithdrawn' },
})
beforeEach(() => {
  providers.details.mockReset().mockResolvedValue({
    slug: 'real-game',
    gameId: '09b6123a-9c0e-4798-ba37-da60377de2ad',
    revisionId: null,
    availability: 'notProvided',
  })
  providers.release.mockReset().mockResolvedValue({
    slug: 'real-game',
    gameId: '09b6123a-9c0e-4798-ba37-da60377de2ad',
    publicationVersion: 1,
    state: 'live',
    release: null,
    withdrawal: null,
  })
  installer.installedByLobby = false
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
  vi.restoreAllMocks()
  await cleanup()
  setClient(undefined)
})
async function detail(client = new QueryClient()) {
  const screen = await render(
    <QueryClientProvider client={client}>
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
  await within(screen.getByTestId('game-action-region')).findByText('Could not open this game.')
  expect(installer.install).not.toHaveBeenCalled()
})
it('blocks repeated install while native installation is pending', async () => {
  installer.stage = 'installing'
  const screen = await detail()
  await fireEvent.press(screen.getByRole('button', { name: 'Confirm in Android' }))
  await waitFor(() => expect(installer.install).not.toHaveBeenCalled())
  expect(screen.getByText('Review the Android prompt to finish installing.')).toBeTruthy()
})

it('keeps confirmation and errors in the sticky action region outside long detail content', async () => {
  installer.stage = 'installing'
  installer.errorMessage = 'Android installation needs attention.'
  const screen = await detail()
  const sticky = within(screen.getByTestId('game-action-region'))
  expect(sticky.getByText('Review the Android prompt to finish installing.')).toBeTruthy()
  expect(sticky.getByText('Android installation needs attention.')).toBeTruthy()
  // The install hook announces the error, so the visible text must not announce itself as well.
  expect(sticky.queryByRole('alert')).toBeNull()
  expect(sticky.queryByText('Information')).toBeNull()
  expect(sticky.getByRole('button', { name: 'Confirm in Android' })).toBeTruthy()
})
it.each(['Play', 'Update'] as const)(
  'uses the supplied %s presentation action in the full detail fixture without native install',
  async (label) => {
    const onPress = vi.fn()
    const presentation: GamePresentation = {
      layout: 'portrait',
      format: label === 'Play' ? 'Play instantly in AZCADE' : 'Android game',
      action: { label, onPress },
      footerCaption: label === 'Play' ? 'Free. Nothing to install.' : '41 min played',
    }
    const runtimeGame = await getClient().getGame('real-game')
    const screen = await render(<GameDetail game={runtimeGame} presentation={presentation} />)
    expect(screen.getByText(presentation.format!)).toBeTruthy()
    expect(screen.getByText(presentation.footerCaption!)).toBeTruthy()
    if (label === 'Play') expect(screen.queryByText('Android game')).toBeNull()
    await fireEvent.press(screen.getByRole('button', { name: label }))
    expect(onPress).toHaveBeenCalledOnce()
    expect(installer.install).not.toHaveBeenCalled()
    expect(installer.launch).not.toHaveBeenCalled()
  },
)
it('offers Share only through an explicitly supplied full-detail callback', async () => {
  const onShare = vi.fn()
  const runtimeGame = await getClient().getGame('real-game')
  const screen = await render(<GameDetail game={runtimeGame} presentation={{ layout: 'landscape', onShare }} />)
  await fireEvent.press(screen.getByRole('button', { name: 'Share' }))
  expect(onShare).toHaveBeenCalledOnce()
  expect(installer.install).not.toHaveBeenCalled()
  expect(installer.launch).not.toHaveBeenCalled()
})

it('shares the public catalog URL and shows a preinstall check without claiming verified installation', async () => {
  const share = vi.spyOn(Share, 'share').mockResolvedValue({ action: Share.sharedAction, activityType: undefined })
  const screen = await detail()
  expect(screen.getByText('AZCADE checks the game before installation.')).toBeTruthy()
  expect(screen.queryByText('Install source')).toBeNull()
  await fireEvent.press(screen.getByRole('button', { name: 'Share' }))
  expect(share).toHaveBeenCalledWith({ message: 'https://azcade.zahdoan.space/catalog?text=Published%20Game' })
  expect(installer.install).not.toHaveBeenCalled()
})

it('keeps private native errors out of the UI when sharing fails', async () => {
  vi.spyOn(Share, 'share').mockRejectedValue(new Error('private native detail'))
  const screen = await detail()
  await fireEvent.press(screen.getByRole('button', { name: 'Share' }))
  await screen.findByText('Could not share this game.')
  expect(screen.queryByText('private native detail')).toBeNull()
  expect(screen.getByRole('button', { name: 'Install' })).toBeTruthy()
})

it.each([true, false])('requires installer attribution before showing the file check (tracked=%s)', async (tracked) => {
  installer.installed = true
  installer.installedByLobby = tracked
  const screen = await detail()
  expect(Boolean(screen.queryByText('AZCADE, file checked'))).toBe(tracked)
  expect(screen.queryByText('AZCADE checks the game before installation.')).toBeNull()
})

it('builds a public Stage 1 link from the name only, encoding reserved characters', async () => {
  const share = vi.spyOn(Share, 'share').mockResolvedValue({ action: Share.sharedAction, activityType: undefined })
  const stage1 = {
    id: game.id,
    maker: game.maker,
    description: game.description,
    category: game.category,
    themeKey: game.themeKey,
    icon: game.icon,
    keyArt: game.keyArt,
    name: 'Café & Chill #1',
    screenshots: [game.keyArt],
    publishedRevisionId: 'rev-1',
    launch: {
      packageName: 'invalid.example',
      versionCode: 1,
      versionName: '1.0',
      sha256: '1'.repeat(64),
      signingCertificateSha256: '2'.repeat(64),
      destination: { kind: 'azcadeApk', artifactId: 'a1', publishedRevisionId: 'rev-1' },
    },
    rewardEligibility: { eligible: false },
  }
  setClient(
    createApiClient({
      apiBaseUrl: DEFAULT_API_BASE,
      fetch: vi.fn<typeof fetch>().mockResolvedValue(new Response(JSON.stringify(stage1))),
    }),
  )
  const screen = await render(
    <QueryClientProvider client={new QueryClient()}>
      <GameScreen />
    </QueryClientProvider>,
  )
  await fireEvent.press(await screen.findByRole('button', { name: 'Share' }))
  expect(share).toHaveBeenCalledWith({
    message: 'https://azcade.zahdoan.space/catalog?text=Caf%C3%A9%20%26%20Chill%20%231',
  })
})

it('renders real extra metadata while preserving Share and APK install', async () => {
  const screen = await render(
    <GameDetail
      game={await getClient().getGame(game.id)}
      metadata={{
        gameId: 'database',
        revisionId: null,
        slug: game.id,
        availability: 'available',
        descriptionLong: 'Owner approved long description.',
        copyright: 'Owner copyright',
        orientation: 'portrait',
        offlineSupported: null,
        oneHandedSupported: null,
      }}
    />,
  )
  expect(screen.getByText('Owner approved long description.')).toBeTruthy()
  expect(screen.getByRole('button', { name: 'Share' })).toBeTruthy()
  await fireEvent.press(screen.getByRole('button', { name: 'Install' }))
  expect(installer.install).toHaveBeenCalledOnce()
})

it('keeps native Open when the shared publication observer reports withdrawal', async () => {
  installer.installed = true
  const screen = await render(<GameDetail game={await getClient().getGame(game.id)} removedFromCatalog />)
  expect(screen.getByText('No longer on AZCADE')).toBeTruthy()
  expect(screen.getByText(removedBody)).toBeTruthy()
  expect(screen.queryByText('No longer on AZCADE. This game is unavailable to install.')).toBeNull()
  await fireEvent.press(screen.getByRole('button', { name: 'Open game' }))
  expect(installer.launch).toHaveBeenCalledOnce()
})

it('renders real release notes without an inactive Version History link', async () => {
  const screen = await render(
    <GameDetail game={await getClient().getGame(game.id)} releaseNotes="Owner-approved update notes" />,
  )
  expect(screen.getByText('Owner-approved update notes')).toBeTruthy()
  expect(screen.queryByText('Version History')).toBeNull()
  expect(screen.getByRole('button', { name: 'Share' })).toBeTruthy()
})

it.each(['different-game', 'different-revision'])(
  'omits raced optional metadata from %s without blocking install',
  async (mismatch) => {
    providers.details.mockResolvedValue({
      slug: 'real-game',
      gameId: mismatch === 'different-game' ? 'another' : '09b6123a-9c0e-4798-ba37-da60377de2ad',
      revisionId: mismatch === 'different-revision' ? 'old-revision' : null,
      availability: 'available',
      descriptionLong: 'Stale optional text',
      copyright: null,
      orientation: null,
    })
    const screen = await detail()
    await screen.findByText('Could not load additional game information.')
    expect(screen.queryByText('Stale optional text')).toBeNull()
    await fireEvent.press(screen.getByRole('button', { name: 'Install' }))
    expect(installer.install).toHaveBeenCalledOnce()
  },
)

it('does not offer installation for a withdrawn game that is no longer installed', async () => {
  const screen = await render(<GameDetail game={await getClient().getGame(game.id)} removedFromCatalog />)
  expect(screen.queryByRole('button', { name: 'Install' })).toBeNull()
  expect(screen.getByText('No longer on AZCADE. This game is unavailable to install.')).toBeTruthy()
  expect(screen.queryByText('No longer on AZCADE')).toBeNull()
  expect(screen.queryByText(removedBody)).toBeNull()
  expect(installer.install).not.toHaveBeenCalled()
})
it('closes an obsolete permission guide and gates its retained Continue callback after withdrawal', async () => {
  installer.stage = 'permissionRequired'
  installer.dismissPermissionGuide.mockClear()
  const item = await getClient().getGame(game.id)
  const screen = await render(<GameDetail game={item} />)
  const continueInstall = permission.continue!
  await screen.rerender(<GameDetail game={item} removedFromCatalog />)
  expect(screen.queryByRole('button', { name: 'I enabled it, continue' })).toBeNull()
  expect(installer.dismissPermissionGuide).toHaveBeenCalledOnce()
  await continueInstall()
  expect(installer.install).not.toHaveBeenCalled()
})

it('shows the removed card between the tags and the description, keeping other detail content', async () => {
  installer.installed = true
  const screen = await render(
    <GameDetail
      game={await getClient().getGame(game.id)}
      presentation={{ layout: 'portrait', tags: ['Sample tag'], about: 'Sample about text.' }}
      removedFromCatalog
    />,
  )
  const tree = JSON.stringify(screen.toJSON())
  const order = ['Sample tag', removedBody, 'Sample about text.'].map((text) => tree.indexOf(text))
  expect(order[0]).toBeGreaterThan(-1)
  expect(order[1]).toBeGreaterThan(order[0])
  expect(order[2]).toBeGreaterThan(order[1])
})

it('shows the removed card when the release route reports an explicit withdrawal', async () => {
  installer.installed = true
  providers.release.mockResolvedValue(publication(2, 'withdrawn'))
  const screen = await detail()
  await screen.findByText(removedBody)
  await fireEvent.press(screen.getByRole('button', { name: 'Open game' }))
  expect(installer.launch).toHaveBeenCalledOnce()
})

it.each(['NOT_FOUND', 'NETWORK', 'INTERNAL'] as const)(
  'never shows the removed card when the release read fails with %s',
  async (code) => {
    installer.installed = true
    providers.release.mockRejectedValue(new ClientError(code, 'Release read failed.'))
    const screen = await detail()
    await screen.findByText('Could not load additional game information.')
    expect(screen.queryByText('No longer on AZCADE')).toBeNull()
    expect(screen.getByRole('button', { name: 'Open game' })).toBeTruthy()
  },
)

it('never shows the removed card while no publication has been observed', async () => {
  installer.installed = true
  providers.release.mockReturnValue(new Promise(() => undefined))
  const screen = await detail()
  expect(screen.queryByText('No longer on AZCADE')).toBeNull()
})

it('never shows the removed card for a withdrawal older than the live publication', async () => {
  installer.installed = true
  providers.release.mockResolvedValue(publication(2, 'withdrawn'))
  const client = new QueryClient()
  observePublication(client, publication(3, 'live') as Publication)
  const screen = await detail(client)
  await waitFor(() => expect(client.getQueryState(['game-release', 'real-game'])?.fetchStatus).toBe('idle'))
  expect(providers.release).toHaveBeenCalledOnce()
  expect(screen.queryByText('No longer on AZCADE')).toBeNull()
  expect(screen.getByRole('button', { name: 'Open game' })).toBeTruthy()
})

const REVISION = 'published-revision'
const METADATA_ERROR = 'Could not load additional game information.'
const livePublication = () => ({
  ...publication(1, 'live'),
  release: { publishedRevisionId: REVISION, releaseNotes: null },
})
const playDetails = (over: Record<string, unknown> = {}) => ({
  slug: 'real-game',
  gameId: '09b6123a-9c0e-4798-ba37-da60377de2ad',
  revisionId: REVISION,
  availability: 'available',
  descriptionLong: 'Declared description.',
  copyright: null,
  orientation: null,
  offlineSupported: null,
  oneHandedSupported: null,
  ...over,
})
type DetailScreen = Awaited<ReturnType<typeof detail>>
function expectNoPlayMetadata(screen: DetailScreen) {
  for (const label of ['Plays in', 'Portrait', 'Landscape', 'One-handed', 'Offline play'])
    expect(screen.queryByText(label)).toBeNull()
}

it.each([
  ['portrait', 'Portrait', 'Landscape'],
  ['landscape', 'Landscape', 'Portrait'],
])('shows the declared %s orientation as a tag and a Plays in row', async (orientation, label, other) => {
  providers.release.mockResolvedValue(livePublication())
  providers.details.mockResolvedValue(playDetails({ orientation }))
  const screen = await detail()
  await screen.findByText('Plays in')
  expect(screen.getAllByText(label)).toHaveLength(2)
  expect(screen.queryByText(other)).toBeNull()
  expect(screen.queryByText(METADATA_ERROR)).toBeNull()
})

it('shows true play tags in the Figma order', async () => {
  providers.release.mockResolvedValue(livePublication())
  providers.details.mockResolvedValue(
    playDetails({ orientation: 'portrait', offlineSupported: true, oneHandedSupported: true }),
  )
  const screen = await detail()
  await screen.findByText('One-handed')
  const tree = JSON.stringify(screen.toJSON())
  const order = ['"Portrait"', '"One-handed"', '"Offline play"', '"Plays in"'].map((text) => tree.indexOf(text))
  expect(order[0]).toBeGreaterThan(-1)
  expect(order).toEqual([...order].sort((a, b) => a - b))
})

it.each([
  ['offlineSupported', 'Offline play', 'One-handed'],
  ['oneHandedSupported', 'One-handed', 'Offline play'],
])('shows only the %s tag when the other value is false', async (key, shown, hidden) => {
  providers.release.mockResolvedValue(livePublication())
  providers.details.mockResolvedValue(playDetails({ offlineSupported: false, oneHandedSupported: false, [key]: true }))
  const screen = await detail()
  await screen.findByText(shown)
  expect(screen.queryByText(hidden)).toBeNull()
  expect(screen.queryByText('Plays in')).toBeNull()
})

it.each([
  ['both', { orientation: 'both' }],
  ['null', {}],
  ['false', { offlineSupported: false, oneHandedSupported: false }],
])('hides %s play values without reporting a load error', async (_name, over) => {
  providers.release.mockResolvedValue(livePublication())
  providers.details.mockResolvedValue(playDetails(over))
  const screen = await detail()
  await screen.findByText('Declared description.')
  expectNoPlayMetadata(screen)
  expect(screen.queryByText(METADATA_ERROR)).toBeNull()
})

it('treats notProvided as no metadata, not as a load error', async () => {
  providers.release.mockResolvedValue(livePublication())
  providers.details.mockResolvedValue(
    playDetails({ availability: 'notProvided', revisionId: null, descriptionLong: null }),
  )
  const client = new QueryClient()
  const screen = await detail(client)
  await waitFor(() => expect(client.getQueryState(['game-details', 'real-game'])?.status).toBe('success'))
  await waitFor(() => expect(client.getQueryState(['game-release', 'real-game'])?.status).toBe('success'))
  expectNoPlayMetadata(screen)
  expect(screen.queryByText(METADATA_ERROR)).toBeNull()
})

const declared = { orientation: 'portrait', offlineSupported: true, oneHandedSupported: true }

it('ignores play metadata declared for another revision', async () => {
  providers.release.mockResolvedValue(livePublication())
  providers.details.mockResolvedValue(playDetails({ ...declared, revisionId: 'old-revision' }))
  const screen = await detail()
  await screen.findByText(METADATA_ERROR)
  expectNoPlayMetadata(screen)
})

it('withholds play metadata until the live release confirms its revision', async () => {
  let resolve: (value: unknown) => void = () => undefined
  providers.release.mockReturnValue(new Promise((done) => (resolve = done)))
  providers.details.mockResolvedValue(playDetails(declared))
  const screen = await detail()
  await screen.findByText('Declared description.')
  expectNoPlayMetadata(screen)
  resolve(livePublication())
  await screen.findByText('Plays in')
  expect(screen.getByText('Offline play')).toBeTruthy()
})

it('withholds play metadata when the release read fails', async () => {
  providers.release.mockRejectedValue(new ClientError('NETWORK', 'Release read failed.'))
  providers.details.mockResolvedValue(playDetails(declared))
  const screen = await detail()
  await screen.findByText(METADATA_ERROR)
  await screen.findByText('Declared description.')
  expectNoPlayMetadata(screen)
})

it('centers the supplied copyright', async () => {
  providers.release.mockResolvedValue(livePublication())
  providers.details.mockResolvedValue(playDetails({ copyright: 'Owner copyright' }))
  const screen = await detail()
  const copyright = await screen.findByText('Owner copyright')
  expect(StyleSheet.flatten(copyright.props.style).textAlign).toBe('center')
})

async function confirmedDetail() {
  providers.release.mockResolvedValue(livePublication())
  providers.details.mockResolvedValue(playDetails(declared))
  const client = new QueryClient()
  const screen = await detail(client)
  await screen.findByText('Plays in')
  return { client, screen }
}
const refetch = (client: QueryClient, key: string) =>
  act(async () => client.refetchQueries({ queryKey: [key, 'real-game'] }))

it.each([
  ['release', ['game-release']],
  ['details', ['game-details']],
  ['release and details', ['game-release', 'game-details']],
])('keeps confirmed play metadata and the portrait media when a %s refetch fails', async (_name, keys) => {
  const { client, screen } = await confirmedDetail()
  const portraitMedia = () =>
    JSON.stringify(screen.toJSON()).includes(`"height":${spacing.mobileLobby.gameMediaHeight}`)
  expect(portraitMedia()).toBe(true)
  if (keys.includes('game-release')) providers.release.mockRejectedValue(new ClientError('NETWORK', 'Offline.'))
  if (keys.includes('game-details')) providers.details.mockRejectedValue(new ClientError('NETWORK', 'Offline.'))
  for (const key of keys) await refetch(client, key)
  await screen.findByText(METADATA_ERROR)
  expect(screen.getAllByText('Portrait')).toHaveLength(2)
  for (const label of ['Plays in', 'One-handed', 'Offline play']) expect(screen.getByText(label)).toBeTruthy()
  expect(portraitMedia()).toBe(true)
})

it('replaces play metadata only after details match a revision that changes while the page is open', async () => {
  const { client, screen } = await confirmedDetail()
  providers.release.mockResolvedValue({
    ...publication(2, 'live'),
    release: { publishedRevisionId: 'next-revision', releaseNotes: null },
  })
  await refetch(client, 'game-release')
  await waitFor(() => expectNoPlayMetadata(screen))
  // A failed read after the change must not bring the old revision back.
  providers.release.mockRejectedValue(new ClientError('NETWORK', 'Offline.'))
  await refetch(client, 'game-release')
  expectNoPlayMetadata(screen)
  providers.details.mockResolvedValue(playDetails({ revisionId: 'next-revision', orientation: 'landscape' }))
  await refetch(client, 'game-details')
  await waitFor(() => expect(screen.getAllByText('Landscape')).toHaveLength(2))
  expect(screen.queryByText('Portrait')).toBeNull()
  expect(screen.queryByText('One-handed')).toBeNull()
})

it('drops play metadata when a removal is confirmed while the page is open', async () => {
  installer.installed = true
  const { client, screen } = await confirmedDetail()
  providers.release.mockResolvedValue(publication(2, 'withdrawn'))
  await refetch(client, 'game-release')
  await screen.findByText(removedBody)
  expectNoPlayMetadata(screen)
})

it('places tags between the tagline and the install check', async () => {
  const { screen } = await confirmedDetail()
  const tree = JSON.stringify(screen.toJSON())
  const order = [game.description, '"One-handed"', 'AZCADE checks the game before installation.'].map((text) =>
    tree.indexOf(text),
  )
  expect(order[0]).toBeGreaterThan(-1)
  expect(order).toEqual([...order].sort((a, b) => a - b))
})
