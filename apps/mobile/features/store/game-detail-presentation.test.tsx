import { cleanup, fireEvent, render } from '@testing-library/react-native'
import { afterEach, expect, it, vi } from 'vitest'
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
