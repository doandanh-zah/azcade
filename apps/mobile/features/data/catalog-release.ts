import { getApiBaseUrl } from './client'

export interface Release {
  publishedRevisionId: string
  artifactId: string
  apkSha256: string
  byteLength: number | null
  publishedAt: string | null
  versionName: string | null
  versionCode: number | null
  packageName: string | null
  signingCertificateSha256: string | null
  identityVerification: {
    status: 'unverified' | 'verified'
    verifiedAt: string | null
    verificationProfileId: string | null
  }
  releaseNotes: string | null
}
export interface Publication {
  gameId: string
  slug: string
  publicationVersion: number
  state: 'live' | 'withdrawn' | 'blocked'
  changedAt: string
  release: Release | null
  withdrawal: { effectiveAt: string; reasonCode: 'publisherWithdrawn' | 'policyBlocked' } | null
}
export interface Page<T> {
  snapshotId: string
  asOf: string
  items: T[]
  nextCursor: string | null
}
export class ProviderError extends Error {
  constructor(
    readonly status: number,
    readonly code: string,
  ) {
    super('Could not load game information.')
  }
}
const fail = (): never => {
  throw new ProviderError(0, 'INVALID_RESPONSE')
}
export const object = (x: unknown): Record<string, unknown> =>
  x !== null && typeof x === 'object' && !Array.isArray(x) ? (x as Record<string, unknown>) : fail()
export const string = (x: unknown): string => (typeof x === 'string' && x.trim() ? x : fail())
const positive = (x: unknown): number => (typeof x === 'number' && Number.isSafeInteger(x) && x > 0 ? x : fail())
export const date = (x: unknown): string =>
  typeof x === 'string' && /^\d{4}-\d\d-\d\dT/.test(x) && Number.isFinite(Date.parse(x)) ? x : fail()
export const nullable = <T>(x: unknown, parse: (value: unknown) => T): T | null => (x === null ? null : parse(x))
const hash = (x: unknown): string => (/^[a-f\d]{64}$/i.test(string(x)) ? (x as string) : fail())
export function parseRelease(input: unknown): Release {
  const x = object(input),
    verification = object(x.identityVerification)
  if (verification.status !== 'verified' && verification.status !== 'unverified') fail()
  const parsed: Release = {
    publishedRevisionId: string(x.publishedRevisionId),
    artifactId: string(x.artifactId),
    apkSha256: hash(x.apkSha256),
    byteLength: nullable(x.byteLength, positive),
    publishedAt: nullable(x.publishedAt, date),
    versionName: nullable(x.versionName, string),
    versionCode: nullable(x.versionCode, positive),
    packageName: nullable(x.packageName, string),
    signingCertificateSha256: nullable(x.signingCertificateSha256, hash),
    releaseNotes: nullable(x.releaseNotes, (value) => (typeof value === 'string' ? value : fail())),
    identityVerification: {
      status: verification.status as 'verified' | 'unverified',
      verifiedAt: nullable(verification.verifiedAt, date),
      verificationProfileId: nullable(verification.verificationProfileId, string),
    },
  }
  if (
    verification.status === 'verified' &&
    [
      parsed.byteLength,
      parsed.versionName,
      parsed.versionCode,
      parsed.packageName,
      parsed.signingCertificateSha256,
      parsed.identityVerification.verifiedAt,
      parsed.identityVerification.verificationProfileId,
    ].some((x) => x === null)
  )
    fail()
  return parsed
}
export function parsePublication(input: unknown): Publication {
  const x = object(input)
  if (!/^[a-f\d]{8}(?:-[a-f\d]{4}){3}-[a-f\d]{12}$/i.test(string(x.gameId))) fail()
  if (!['live', 'withdrawn', 'blocked'].includes(string(x.state))) fail()
  const withdrawal = x.withdrawal === null ? null : object(x.withdrawal)
  if (x.state === 'live' ? withdrawal !== null || x.release === null : withdrawal === null || x.release !== null) fail()
  if (withdrawal && withdrawal.reasonCode !== (x.state === 'blocked' ? 'policyBlocked' : 'publisherWithdrawn')) fail()
  return {
    gameId: x.gameId as string,
    slug: string(x.slug),
    publicationVersion: positive(x.publicationVersion),
    state: x.state as Publication['state'],
    changedAt: date(x.changedAt),
    release: nullable(x.release, parseRelease),
    withdrawal: withdrawal
      ? {
          effectiveAt: date(withdrawal.effectiveAt),
          reasonCode: withdrawal.reasonCode as 'publisherWithdrawn' | 'policyBlocked',
        }
      : null,
  }
}
/** Cache is per complete request URL, never shared between games or cursor pages. */
export function createPublicProvider(base = getApiBaseUrl(), request: typeof fetch = fetch) {
  const cache = new Map<string, { etag: string; body: unknown }>()
  return async <T>(path: string, parse: (body: unknown) => T): Promise<T> => {
    const url = `${base.replace(/\/+$/, '')}/v1/${path}`,
      old = cache.get(url)
    let response: Response
    try {
      response = await request(url, { headers: old ? { 'If-None-Match': old.etag } : {} })
    } catch {
      throw new ProviderError(0, 'NETWORK')
    }
    if (response.status === 304) return old ? parse(old.body) : fail()
    if (!response.ok) {
      const body = await response.json().catch(() => null)
      if (response.status === 409 && body?.error?.code === 'SNAPSHOT_EXPIRED') cache.clear()
      throw new ProviderError(response.status, typeof body?.error?.code === 'string' ? body.error.code : 'HTTP_ERROR')
    }
    const body: unknown = await response.json().catch(fail),
      value = parse(body),
      etag = response.headers.get('etag')
    if (etag) cache.set(url, { etag, body })
    else cache.delete(url)
    return value
  }
}
function parsePage<T>(input: unknown, parse: (body: unknown) => T, feed: boolean): Page<T> {
  const x = object(input)
  const items: unknown[] = Array.isArray(x.items) ? x.items : fail()
  const nextCursor = nullable(x.nextCursor, string)
  if (feed && x.complete !== (nextCursor === null)) fail()
  return { snapshotId: string(x.snapshotId), asOf: date(x.asOf), items: items.map(parse), nextCursor }
}
export function createReleaseClient(base?: string, request?: typeof fetch) {
  const get = createPublicProvider(base, request)
  async function all<T>(path: string, parse: (body: unknown) => T, feed: boolean): Promise<Page<T>> {
    for (let attempt = 0; attempt < 2; attempt++) {
      let result: Page<T> | undefined,
        cursor: string | null = null
      const seen = new Set<string>()
      try {
        for (let page = 0; page < 100; page++) {
          const next: Page<T> = await get(
            `${path}?limit=50${cursor ? `&cursor=${encodeURIComponent(cursor)}` : ''}`,
            (value) => parsePage(value, parse, feed),
          )
          if (result && (result.snapshotId !== next.snapshotId || result.asOf !== next.asOf)) fail()
          result = { ...next, items: [...(result?.items ?? []), ...next.items] }
          if (next.nextCursor === null) return result
          if (seen.has(next.nextCursor)) fail()
          seen.add(next.nextCursor)
          cursor = next.nextCursor
        }
        fail()
      } catch (error) {
        if (
          !(error instanceof ProviderError) ||
          error.status !== 409 ||
          error.code !== 'SNAPSHOT_EXPIRED' ||
          attempt === 1
        )
          throw error
      }
    }
    return fail()
  }
  const slugPath = (slug: string) => `catalog/games/${encodeURIComponent(string(slug))}`
  return {
    releases: () => all('catalog/releases', parsePublication, true),
    release: (slug: string) =>
      get(`${slugPath(slug)}/release`, (value) => {
        const item = parsePublication(value)
        return item.slug === slug ? item : fail()
      }),
    versions: (slug: string) =>
      all(
        `${slugPath(slug)}/versions`,
        (value) => {
          const x = object(value)
          if (typeof x.isCurrent !== 'boolean') fail()
          return { ...parseRelease(x), isCurrent: x.isCurrent }
        },
        false,
      ),
  }
}
export function canUpdate(
  publication: Publication,
  local?: { packageName: string; signingCertificateSha256: string; versionCode: number },
) {
  const release = publication.release
  return (
    !!local &&
    publication.state === 'live' &&
    release?.identityVerification.status === 'verified' &&
    release.packageName === local.packageName &&
    release.signingCertificateSha256?.toLowerCase() === local.signingCertificateSha256.toLowerCase() &&
    Number.isSafeInteger(local.versionCode) &&
    local.versionCode > 0 &&
    release.versionCode !== null &&
    release.versionCode > local.versionCode
  )
}
