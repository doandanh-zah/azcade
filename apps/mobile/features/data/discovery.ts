import { useQuery } from '@tanstack/react-query'
import { getApiBaseUrl } from './client'
import { ClientError } from './client-error'
import type { ImageRef } from './types'
import { preferenceIds } from '../onboarding/storage'

interface CuratedItem {
  id: string
  title: string
  summary: string | null
  artwork: ImageRef | null
  gameSlugs: string[]
}
export interface DiscoveryCollection extends CuratedItem {
  kind: 'editorial' | 'weekendPicks'
  startsAt: string | null
  endsAt: string | null
  updatedAt: string | null
}
export interface StudioStory extends CuratedItem {
  studioId: string
  body: string
  publishedAt: string | null
}
export interface CuratedDiscovery {
  snapshotId: string
  asOf: string
  availability: 'available' | 'notProvided'
  collections: DiscoveryCollection[] | null
  stories: StudioStory[] | null
  preferenceVocabulary: { version: 1; ids: string[] }
}
function invalid(): never {
  throw new ClientError('INTERNAL', 'Could not load curated games.')
}
const object = (v: unknown): v is Record<string, unknown> => !!v && typeof v === 'object' && !Array.isArray(v)
const text = (v: unknown): v is string => typeof v === 'string' && !!v.trim()
const keys = (v: Record<string, unknown>, names: string[]) => Object.keys(v).sort().join(',') === names.sort().join(',')
const date = (v: unknown) =>
  v === null ||
  (text(v) &&
    /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d+)?(?:Z|\+00:00)$/.test(v) &&
    Number.isFinite(Date.parse(v)) &&
    new Date(v).toISOString().slice(0, 19) === v.slice(0, 19))
function item(v: unknown): v is Record<string, unknown> {
  if (!object(v) || !text(v.id) || !text(v.title) || !(v.summary === null || typeof v.summary === 'string'))
    return false
  if (
    !Array.isArray(v.gameSlugs) ||
    !v.gameSlugs.every((s) => typeof s === 'string' && /^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(s)) ||
    new Set(v.gameSlugs).size !== v.gameSlugs.length
  )
    return false
  if (v.artwork === null) return true
  if (
    !object(v.artwork) ||
    Object.keys(v.artwork).sort().join(',') !== 'kind,url' ||
    v.artwork.kind !== 'url' ||
    !text(v.artwork.url)
  )
    return false
  try {
    const url = new URL(v.artwork.url)
    return url.protocol === 'https:' && !url.username && !url.password && !url.search && !url.hash
  } catch {
    return false
  }
}
export function parseCuratedDiscovery(v: unknown): CuratedDiscovery {
  if (
    !object(v) ||
    !keys(v, ['snapshotId', 'asOf', 'availability', 'collections', 'stories', 'preferenceVocabulary']) ||
    !text(v.snapshotId) ||
    !text(v.asOf) ||
    !date(v.asOf) ||
    !object(v.preferenceVocabulary) ||
    !keys(v.preferenceVocabulary, ['version', 'ids']) ||
    v.preferenceVocabulary.version !== 1 ||
    JSON.stringify(v.preferenceVocabulary.ids) !== JSON.stringify(preferenceIds)
  )
    invalid()
  if (v.availability === 'notProvided') {
    if (v.collections !== null || v.stories !== null) invalid()
  } else if (v.availability === 'available') {
    if (!Array.isArray(v.collections) || !Array.isArray(v.stories)) invalid()
    if (
      !v.collections.every(
        (c) =>
          item(c) &&
          keys(c, ['id', 'kind', 'title', 'summary', 'artwork', 'gameSlugs', 'startsAt', 'endsAt', 'updatedAt']) &&
          ['editorial', 'weekendPicks'].includes(String(c.kind)) &&
          date(c.startsAt) &&
          date(c.endsAt) &&
          date(c.updatedAt) &&
          (!c.startsAt || !c.endsAt || Date.parse(String(c.startsAt)) <= Date.parse(String(c.endsAt))),
      )
    )
      invalid()
    if (
      !v.stories.every(
        (s) =>
          item(s) &&
          keys(s, ['id', 'studioId', 'title', 'summary', 'body', 'artwork', 'gameSlugs', 'publishedAt']) &&
          typeof s.studioId === 'string' &&
          /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/.test(s.studioId) &&
          text(s.body) &&
          date(s.publishedAt),
      )
    )
      invalid()
    if (
      new Set(v.collections.map((c) => c.id)).size !== v.collections.length ||
      new Set(v.stories.map((s) => s.id)).size !== v.stories.length
    )
      invalid()
  } else invalid()
  return v as unknown as CuratedDiscovery
}

export async function readCuratedDiscovery(): Promise<CuratedDiscovery> {
  let response: Response
  try {
    response = await fetch(`${getApiBaseUrl()}v1/catalog/discovery`, { credentials: 'omit' })
  } catch {
    throw new ClientError('NETWORK', 'Could not load curated games.')
  }
  if (!response.ok) throw new ClientError('INTERNAL', 'Could not load curated games.')
  try {
    return parseCuratedDiscovery(await response.json())
  } catch {
    return invalid()
  }
}
export function useCuratedDiscovery() {
  return useQuery({ queryKey: ['curated-discovery'], queryFn: readCuratedDiscovery, retry: false })
}
