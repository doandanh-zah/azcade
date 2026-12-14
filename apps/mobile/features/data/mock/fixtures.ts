/**
 * MOCK DATA. Every value in this file is fake and exists only so Gate 1 screens can run without a backend.
 * Game names and the player numbers (paint 240, 40 of 100 today, the 8 rank rows) come from the Figma v4.1 mock.
 * Categories, prices, paint per round, copy and canvas size are MOCK placeholders, not product numbers.
 * Values nobody has yet stay `TBD`. Never show these as real figures.
 */
import {
  type Achievement,
  type CanvasGrid,
  type Category,
  type CategoryId,
  type DeviceGame,
  type Game,
  type Price,
  type Season,
  TBD,
  type WalletBalance,
} from '../types'

export const MOCK_SEASON: Season = {
  id: 0,
  name: 'Season 0',
  status: 'active',
  startsAt: '2026-12-28T00:00:00Z', // MOCK
  endsAt: '2027-01-04T00:00:00Z', // MOCK
  paintPerPixel: 1, // docs/PRODUCT.md default: 1 paint = 1 pixel
  dailyPaintCap: 100, // MOCK (Figma "40 of 100"); real value is onchain `daily_paint_cap`
}

export const MOCK_CATEGORY_NAMES: Record<CategoryId, string> = {
  gameFi: 'GameFi',
  action: 'Action',
  puzzle: 'Puzzle',
  adventure: 'Adventure',
  casual: 'Casual',
  strategy: 'Strategy',
  racing: 'Racing',
  sports: 'Sports',
  card: 'Card',
  board: 'Board',
  multiplayer: 'Multiplayer',
  retro: 'Retro',
}

const FREE: Price = { kind: 'free' }
const usdc = (amount: string): Price => ({ kind: 'paid', currency: 'USDC', amount })

function mockGame(
  id: string,
  themeKey: string,
  name: string,
  category: CategoryId,
  price: Price,
  installed: boolean,
  description: string,
): Game {
  const art = (part: string) => ({ kind: 'mock' as const, key: `${themeKey}/${part}` })
  return {
    id,
    name,
    maker: TBD,
    category,
    themeKey,
    icon: art('icon'),
    keyArt: art('keyArt'),
    screenshots: [art('shot1'), art('shot2'), art('shot3')],
    description,
    paintPerRound: 10, // MOCK
    price,
    installed,
    owned: price.kind === 'free',
  }
}

// MOCK: categories, prices and descriptions are placeholders. Names and theme keys come from Figma v4.1.
export const MOCK_GAMES: readonly Game[] = [
  mockGame(
    'comet-courier',
    'cometCourier',
    'Comet Courier',
    'gameFi',
    FREE,
    true,
    'Deliver parcels across a busy star lane.',
  ),
  mockGame('block-bloom', 'blockBloom', 'Block Bloom', 'puzzle', FREE, true, 'Clear blocks to grow a garden.'),
  mockGame('orbit-hop', 'orbitHop', 'Orbit Hop', 'casual', FREE, false, 'Hop between orbits without falling.'),
  mockGame(
    'ember-run',
    'emberRun',
    'Ember Run',
    'action',
    usdc('2990000'), // MOCK price, real price [TBD]
    false,
    'Outrun the fire, one tap at a time.',
  ),
  mockGame('tide-tiles', 'tideTiles', 'Tide Tiles', 'puzzle', FREE, false, 'Match tiles before the tide turns.'),
  mockGame(
    'rune-runner',
    'runeRunner',
    'Rune Runner',
    'adventure',
    usdc('4990000'), // MOCK price, real price [TBD]
    false,
    'Run old ruins and collect runes.',
  ),
]

export const MOCK_DISCOVERY_IDS = {
  hero: [
    { id: 'featured', eyebrow: 'Featured', title: 'Deliver across the stars', gameIds: ['comet-courier'] },
    { id: 'puzzles', eyebrow: 'Season 0', title: 'Earn paint in puzzles', gameIds: ['block-bloom', 'tide-tiles'] },
  ],
  topCharts: ['comet-courier', 'block-bloom', 'orbit-hop', 'tide-tiles'],
  topPaid: ['ember-run', 'rune-runner'],
  newOnAzcade: ['rune-runner', 'tide-tiles', 'orbit-hop'],
}

export function mockCategories(games: readonly Game[]): Category[] {
  return Object.entries(MOCK_CATEGORY_NAMES).map(([id, name]) => ({
    id: id as CategoryId,
    name,
    gameCount: games.filter((game) => game.category === id).length,
  }))
}

function achievement(
  id: string,
  gameId: string,
  title: string | null,
  description: string | null,
  state: Achievement['state'],
): Achievement {
  return { id, gameId, title, description, state, paintReward: TBD, rarity: TBD }
}

export const MOCK_ACHIEVEMENTS: readonly Achievement[] = [
  achievement('cc-first', 'comet-courier', 'First delivery', 'Finish your first route.', {
    kind: 'unlocked',
    unlockedAt: '2026-12-28T10:00:00Z',
  }),
  achievement('cc-streak', 'comet-courier', 'On a roll', 'Deliver 10 parcels in one run.', {
    kind: 'locked',
    progress: { current: 4, target: 10 },
  }),
  achievement('cc-night', 'comet-courier', 'Night shift', 'Play a round after midnight.', {
    kind: 'locked',
    progress: null,
  }),
  achievement('cc-secret', 'comet-courier', null, null, { kind: 'secret' }),
  achievement('bb-first', 'block-bloom', 'First bloom', 'Clear your first board.', { kind: 'locked', progress: null }),
]

/** Revealed when a secret achievement unlocks. */
export const MOCK_SECRET_REVEALS: Record<string, { title: string; description: string }> = {
  'cc-secret': { title: 'Hidden lane', description: 'Find the shortcut behind the moon.' },
}

/** Paint an achievement asks for in the mock. Real amounts come from AZCADE config `[TBD]`. */
export const MOCK_ACHIEVEMENT_PAINT = 5

export const MOCK_PLAYER = {
  sgtMint: 'mock-sgt-mint-you',
  wallet: 'mock-wallet-you',
  paintBalance: 240,
  earnedToday: 40,
  pixelsSprayed: 312,
}

export const MOCK_WALLET: Omit<WalletBalance, 'paint'> = {
  solLamports: '1500000000', // MOCK 1.5 SOL
  usdc: '12000000', // MOCK 12 USDC
}

/** Other players on the leaderboard (Figma 7o). The player is inserted by pixels sprayed. */
export const MOCK_OTHER_PLAYERS = [1240, 980, 865, 702, 540, 418, 276].map((pixelsSprayed, index) => ({
  wallet: `mock-wallet-${index + 1}`,
  pixelsSprayed,
}))

export const MOCK_CANVAS_GRID: CanvasGrid = {
  width: 512, // MOCK, real grid size [TBD: contract lane]
  height: 256, // MOCK
  chunkSize: 64, // docs/ONCHAIN.md CanvasChunk (64 x 64)
  bounds: { west: -180, south: -85, east: 180, north: 85 }, // MOCK
}

// Figma 2035:40867. The mock city begins at grid chunk (2,1).
export const MOCK_OPEN_CHUNKS = [
  { cx: 2, cy: 1 },
  { cx: 2, cy: 2 },
  { cx: 2, cy: 3 },
  { cx: 3, cy: 3 },
]

export const MOCK_SPRAYED_AT = '2026-12-28T12:00:00Z'

const city = new Map<string, number>()
function stamp(x: number, y: number, palette: number, rows: string[] = ['#']) {
  rows.forEach((row, dy) =>
    [...row].forEach((cell, dx) => {
      if (cell === '#') city.set(`${x + dx},${y + dy}`, palette)
    }),
  )
}
stamp(34, 30, 7, ['.##.##.', '#######', '#######', '.#####.', '..###..', '...#...'])
stamp(9, 56, 14, ['...#...', '..###..', '#######', '.#####.', '.##.##.', '#.....#'])
stamp(52, 95, 17, ['..#..', '.###.', '#####', '.###.'])
stamp(54, 99, 30, ['#', '#'])
stamp(14, 118, 14, ['.####.', '#.##.#', '######', '#.##.#', '##..##', '.####.'])
for (const [x, y, color] of [
  [20, 20, 7],
  [21, 20, 14],
  [60, 44, 17],
  [61, 45, 22],
  [44, 80, 7],
  [45, 80, 14],
  [45, 81, 17],
  [10, 140, 22],
  [64, 130, 7],
  [30, 100, 14],
])
  stamp(x, y, color)

export function mockSeedPixel(x: number, y: number): number | null {
  return city.get(`${x - 2 * MOCK_CANVAS_GRID.chunkSize},${y - MOCK_CANVAS_GRID.chunkSize}`) ?? null
}

export const MOCK_DEVICE_GAMES: readonly DeviceGame[] = [
  'Paper Sky',
  'Gem Fall',
  'Kart Dash',
  'Toy Tanks',
  'Leaf Grid',
  'Knight Board',
].map((name) => {
  const slug = name.toLowerCase().replace(/\s+/g, '')
  return { packageName: `mock.device.${slug}`, name, icon: { kind: 'mock', key: `device/${slug}` }, earnsPaint: false }
})
