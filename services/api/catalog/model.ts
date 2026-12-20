export const CATEGORY_IDS = [
  'gameFi',
  'action',
  'puzzle',
  'adventure',
  'casual',
  'strategy',
  'racing',
  'sports',
  'card',
  'board',
  'multiplayer',
  'retro',
] as const
export type CategoryId = typeof CATEGORY_IDS[number]
export interface UrlImage {
  kind: 'url'
  url: string
}
export interface GameDto {
  id: string
  name: string
  maker: string | null
  category: CategoryId
  themeKey: string
  icon: UrlImage
  keyArt: UrlImage
  screenshots: UrlImage[]
  description: string
  azcPerRound: number | null
  price: { kind: 'free' }
  owned: true
}
export interface Category {
  id: CategoryId
  name: string
  gameCount: number
}
export class CatalogError extends Error {
  constructor(
    readonly kind: 'invalidSource' | 'invalidQuery' | 'paidBlocked',
    message: string,
  ) {
    super(message)
    this.name = 'CatalogError'
  }
}
const names = [
  'GameFi',
  'Action',
  'Puzzle',
  'Adventure',
  'Casual',
  'Strategy',
  'Racing',
  'Sports',
  'Card',
  'Board',
  'Multiplayer',
  'Retro',
]
const baseFields = [
  'id',
  'name',
  'maker',
  'category',
  'themeKey',
  'icon',
  'keyArt',
  'screenshots',
  'description',
  'price',
]
function fail(): never {
  throw new CatalogError('invalidSource', 'Invalid published catalog')
}
function record(value: unknown): Record<string, unknown> {
  if (value === null || typeof value !== 'object' || Array.isArray(value)) {
    fail()
  }
  return value as Record<string, unknown>
}
function exact(value: Record<string, unknown>, keys: readonly string[]): void {
  if (
    Object.keys(value).length !== keys.length ||
    keys.some((key) => !Object.hasOwn(value, key))
  ) fail()
}
function text(value: unknown): string {
  if (typeof value !== 'string' || !value.trim()) fail()
  return value
}
function image(value: unknown): UrlImage {
  const source = record(value)
  exact(source, ['kind', 'url'])
  if (source.kind !== 'url') fail()
  const url = text(source.url)
  try {
    const parsed = new URL(url)
    if (
      !['https:', 'http:'].includes(parsed.protocol) || parsed.username ||
      parsed.password
    ) fail()
  } catch {
    fail()
  }
  return { kind: 'url', url }
}
function category(value: unknown): CategoryId {
  if (typeof value !== 'string' || !CATEGORY_IDS.some((id) => id === value)) {
    fail()
  }
  return value as CategoryId
}
function parseGame(value: unknown, themes: ReadonlySet<string>): GameDto {
  const source = record(value)
  const hasAzc = Object.hasOwn(source, 'azcPerRound')
  const hasLegacyPaint = Object.hasOwn(source, 'paintPerRound')
  if (hasAzc === hasLegacyPaint) fail()
  exact(source, [...baseFields, hasAzc ? 'azcPerRound' : 'paintPerRound'])
  const price = record(source.price)
  if (price.kind === 'paid') {
    throw new CatalogError(
      'paidBlocked',
      'Paid catalog awaits an approved currency policy',
    )
  }
  exact(price, ['kind'])
  if (price.kind !== 'free') fail()
  const id = text(source.id)
  if (!/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(id)) fail()
  const themeKey = text(source.themeKey)
  if (!themes.has(themeKey)) fail()
  if (source.maker !== null && typeof source.maker !== 'string') fail()
  const azc = hasAzc ? source.azcPerRound : source.paintPerRound
  if (
    azc !== null &&
    (typeof azc !== 'number' || !Number.isSafeInteger(azc) || azc < 0)
  ) fail()
  if (!Array.isArray(source.screenshots)) fail()
  return {
    id,
    name: text(source.name),
    maker: source.maker as string | null,
    category: category(source.category),
    themeKey,
    icon: image(source.icon),
    keyArt: image(source.keyArt),
    screenshots: source.screenshots.map(image),
    description: text(source.description),
    azcPerRound: azc as number | null,
    price: { kind: 'free' },
    owned: true,
  }
}
/** The caller must supply a complete published projection, never drafts or device data. */
export function createCatalog(
  source: unknown,
  approvedThemeKeys: readonly string[],
) {
  if (!Array.isArray(source)) fail()
  if (approvedThemeKeys.some((key) => typeof key !== 'string' || !key.trim())) {
    fail()
  }
  const themes = new Set(approvedThemeKeys)
  const games = source.map((game) => parseGame(game, themes))
  if (new Set(games.map((game) => game.id)).size !== games.length) fail()
  return {
    categories(): Category[] {
      return CATEGORY_IDS.map((id, index) => ({
        id,
        name: names[index],
        gameCount: games.filter((game) => game.category === id).length,
      }))
    },
    list(query: unknown = {}): GameDto[] {
      if (query === null || typeof query !== 'object' || Array.isArray(query)) {
        throw new CatalogError('invalidQuery', 'Invalid catalog filters')
      }
      const filters = query as Record<string, unknown>
      if (
        Object.keys(filters).some((key) =>
          !['text', 'category'].includes(key)
        ) ||
        (filters.text !== undefined && typeof filters.text !== 'string') ||
        (filters.category !== undefined &&
          !CATEGORY_IDS.some((id) => id === filters.category))
      ) {
        throw new CatalogError('invalidQuery', 'Invalid catalog filters')
      }
      const needle = typeof filters.text === 'string'
        ? filters.text.trim().toLowerCase()
        : ''
      return structuredClone(
        games.filter((game) =>
          (!filters.category || game.category === filters.category) &&
          game.name.toLowerCase().includes(needle)
        ),
      )
    },
    detail(slug: string): GameDto | null {
      return structuredClone(games.find((game) => game.id === slug) ?? null)
    },
    library(): never {
      throw new CatalogError(
        'paidBlocked',
        'Paid library requires approved payment and entitlement policies',
      )
    },
  }
}
