import {
  createPublicProvider,
  createReleaseClient,
  date,
  nullable,
  object,
  ProviderError,
  string,
} from './catalog-release'

export interface DetailMetadata {
  revisionId: string | null
  gameId: string
  slug: string
  availability: 'available' | 'notProvided'
  descriptionLong: string | null
  copyright: string | null
  orientation: 'portrait' | 'landscape' | 'both' | null
  offlineSupported: boolean | null
  oneHandedSupported: boolean | null
}
const invalid = (): never => {
  throw new ProviderError(0, 'INVALID_RESPONSE')
}
const text = (x: unknown) => (typeof x === 'string' ? x : invalid())
/** Project only fields the current approved Detail UI can render honestly. */
export function parseDetails(input: unknown, slug: string): DetailMetadata {
  const x = object(input),
    c = object(x.capabilities)
  if (x.slug !== slug || !/^[a-f\d]{8}(?:-[a-f\d]{4}){3}-[a-f\d]{12}$/i.test(string(x.gameId))) invalid()
  string(x.snapshotId)
  date(x.asOf)
  if (x.availability !== 'available' && x.availability !== 'notProvided') invalid()
  if (x.deliveryFormat !== 'androidApk') invalid()
  if (c.orientation !== null && !['portrait', 'landscape', 'both'].includes(string(c.orientation))) invalid()
  for (const key of ['offlineSupported', 'oneHandedSupported'])
    if (c[key] !== null && typeof c[key] !== 'boolean') invalid()
  if (c.sessionMinutes !== null) {
    const time = object(c.sessionMinutes)
    if (
      ![time.min, time.max].every((n) => typeof n === 'number' && Number.isSafeInteger(n) && n >= 0) ||
      Number(time.min) > Number(time.max)
    )
      invalid()
  }
  for (const [key, allowed] of [
    ['playModes', ['singlePlayer', 'localMultiplayer', 'onlineMultiplayer']],
    ['preferenceTags', ['quick-runs', 'slow-cozy', 'puzzles', 'racing', 'tactics']],
  ] as const) {
    const value = c[key]
    if (
      value !== null &&
      (!Array.isArray(value) || value.some((v) => typeof v !== 'string' || !allowed.some((a) => a === v)))
    )
      invalid()
  }
  let revisionId: string | null = null
  if (x.capabilitiesProvenance !== null) {
    const p = object(x.capabilitiesProvenance)
    if (p.source !== 'publisherDeclaration') invalid()
    revisionId = string(p.revisionId)
    date(p.updatedAt)
  } else if (Object.values(c).some((value) => value !== null)) invalid()
  const optional = [
    'descriptionLong',
    'copyright',
    'supportUrl',
    'trailer',
    'relatedGameSlugs',
    'awards',
    'capabilitiesProvenance',
  ]
  if (
    x.availability === 'notProvided' &&
    (optional.some((key) => x[key] !== null) || Object.values(c).some((value) => value !== null))
  )
    invalid()
  return {
    revisionId,
    gameId: x.gameId as string,
    slug,
    availability: x.availability as DetailMetadata['availability'],
    descriptionLong: nullable(x.descriptionLong, text),
    copyright: nullable(x.copyright, text),
    orientation: c.orientation as DetailMetadata['orientation'],
    offlineSupported: c.offlineSupported as DetailMetadata['offlineSupported'],
    oneHandedSupported: c.oneHandedSupported as DetailMetadata['oneHandedSupported'],
  }
}
export function createGameProviders(base?: string, request?: typeof fetch) {
  const get = createPublicProvider(base, request),
    release = createReleaseClient(base, request)
  return {
    release: release.release,
    details: (slug: string) =>
      get(`catalog/games/${encodeURIComponent(string(slug))}/details`, (body) => parseDetails(body, slug)),
  }
}
let providers: ReturnType<typeof createGameProviders> | undefined
export const getGameProviders = () => (providers ??= createGameProviders())
