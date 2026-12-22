import { cleanup, fireEvent, render } from '@testing-library/react-native'
import { afterEach, expect, it, vi } from 'vitest'
import { GameMedia } from './game-detail-media'
import { GameActionBar } from './game-detail-actions'
import { GameExtras, GameReviews, type GamePresentation } from './game-detail-presentation'
vi.mock('expo-router', () => ({ router: {}, useSitemap: () => undefined }))
vi.mock('expo-image', () => ({ Image: () => null }))
afterEach(cleanup)
// Isolated design-state fixture. Never imported by the app or catalog provider.
const presentation: GamePresentation = {
  layout: 'portrait',
  tags: ['Portrait', 'One-handed'],
  notice: { kind: 'update', title: 'Update available', body: 'A new version passed AZCADE review.' },
  progress: { played: '4.2 h', completed: 4, total: 6 },
  release: { summary: 'Smoother first launch.' },
  ratings: {
    average: '4.6',
    count: 86,
    distribution: [75, 12, 8, 4, 1],
    canRate: true,
    reviews: [
      {
        id: 'sample',
        title: 'Perfect for the bus ride',
        author: 'sample_player',
        date: 'Dec 18',
        stars: 5,
        played: '12.4 h',
        body: 'Sample review in test only.',
        response: 'Sample response.',
      },
    ],
  },
  awards: [
    {
      id: 'pick',
      image: { kind: 'url', url: 'https://example.invalid/badge.png' },
      title: 'AZCADE Pick',
      description: 'Chosen by the AZCADE team.',
    },
  ],
}
it('renders depicted optional detail sections from explicitly supplied presentation data', async () => {
  const screen = await render(<GameExtras data={presentation} installed />)
  for (const title of [
    'Update available',
    'Your progress',
    "What's New",
    'Ratings & Reviews',
    'Awards & Badges',
    'Developer Response',
  ])
    expect(screen.getByText(title)).toBeTruthy()
  expect(screen.getByText('4 of 6')).toBeTruthy()
  expect(screen.getByText('Write a Review')).toBeTruthy()
})
it('renders removed state without an invented update action', async () => {
  const screen = await render(
    <GameExtras
      data={{
        layout: 'portrait',
        notice: { kind: 'removed', title: 'No longer on AZCADE', body: 'Your installed copy still opens.' },
      }}
      installed
    />,
  )
  expect(screen.getByText('No longer on AZCADE')).toBeTruthy()
  expect(screen.queryByText('Update')).toBeNull()
  expect(screen.queryByText('Ratings & Reviews')).toBeNull()
})
it('keeps review sorting and writing delegated to the verified provider', async () => {
  const onSort = vi.fn(),
    onWrite = vi.fn()
  const screen = await render(
    <GameReviews
      name="Sample game"
      icon={{ kind: 'url', url: 'https://example.invalid/icon.png' }}
      ratings={{ ...presentation.ratings!, onWrite }}
      sort="Most Helpful"
      onSort={onSort}
    />,
  )
  await fireEvent.press(screen.getByText('Most Recent'))
  expect(onSort).toHaveBeenCalledWith('Most Recent')
  await fireEvent.press(screen.getByText('Write'))
  expect(onWrite).toHaveBeenCalledOnce()
})

it('keeps preview media inert without a verified trailer callback', async () => {
  const screen = await render(
    <GameMedia
      items={[{ image: { kind: 'url', url: 'https://example.invalid/art.png' } }]}
      portrait={false}
      width={412}
      onBack={vi.fn()}
    />,
  )
  expect(screen.queryByRole('button', { name: 'Watch preview' })).toBeNull()
  expect(screen.queryByRole('button', { name: 'Share' })).toBeNull()
})
it('renders depicted media and Play action only through explicit preview providers', async () => {
  const watch = vi.fn(),
    play = vi.fn()
  const screen = await render(
    <>
      <GameMedia
        items={[{ image: { kind: 'url', url: 'https://example.invalid/art.png' }, duration: '0:15', onWatch: watch }]}
        portrait
        width={412}
        onBack={vi.fn()}
      />
      <GameActionBar caption="Free. Nothing to install." action={{ label: 'Play', onPress: play }} />
    </>,
  )
  await fireEvent.press(screen.getByRole('button', { name: 'Watch preview' }))
  expect(watch).toHaveBeenCalledOnce()
  expect(screen.getByText('0:15')).toBeTruthy()
  await fireEvent.press(screen.getByRole('button', { name: 'Play' }))
  expect(play).toHaveBeenCalledOnce()
})
