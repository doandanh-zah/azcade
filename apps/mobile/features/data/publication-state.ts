import { useQuery, useQueryClient, type QueryClient } from '@tanstack/react-query'
import { createReleaseClient, type Publication } from './catalog-release'

type Observation = { publication: Publication; liveVersion: number }
type Observations = Record<string, Observation>
const stateKey = ['publication-state'] as const
const publicationKey = (slug: string) => ['game-release', slug] as const
const own = (records: Observations | undefined, slug: string) =>
  records && Object.prototype.hasOwnProperty.call(records, slug) ? records[slug] : undefined

export function getObservedPublication(cache: QueryClient, slug: string) {
  const observed = own(cache.getQueryData<Observations>(stateKey), slug)?.publication
  const direct = cache.getQueryData<Publication>(publicationKey(slug))
  if (!observed) return direct
  return direct && direct.gameId === observed.gameId && direct.publicationVersion > observed.publicationVersion
    ? direct
    : observed
}
/** Public observations only. Never infer state from a missing record or local inventory. */
export function observePublication(cache: QueryClient, item: Publication): Publication {
  const state = cache.getQueryData<Observations>(stateKey) ?? {}
  const previous = own(state, item.slug)
  const old = getObservedPublication(cache, item.slug)
  if (old && old.gameId !== item.gameId) return old
  const publication = old && old.publicationVersion >= item.publicationVersion ? old : item
  const liveVersion = Math.max(
    previous?.liveVersion ?? 0,
    old?.state === 'live' ? old.publicationVersion : 0,
    publication.state === 'live' ? publication.publicationVersion : 0,
  )
  if (previous?.publication !== publication || previous.liveVersion !== liveVersion) {
    cache.setQueryData<Observations>(stateKey, { ...state, [item.slug]: { publication, liveVersion } })
  }
  if (cache.getQueryData(publicationKey(item.slug)) !== publication)
    cache.setQueryData(publicationKey(item.slug), publication)
  return publication
}
export function publicationRemoved(cache: QueryClient, slug: string) {
  const record = own(cache.getQueryData<Observations>(stateKey), slug)
  return !!record && record.publication.state !== 'live' && record.publication.publicationVersion > record.liveVersion
}
let client: ReturnType<typeof createReleaseClient> | undefined

/** One complete global feed, shared by all installations. No per-installed-game requests. */
export function useGlobalPublications() {
  const cache = useQueryClient()
  const state = useQuery({
    queryKey: stateKey,
    initialData: {} as Observations,
    enabled: false,
    queryFn: () => cache.getQueryData<Observations>(stateKey) ?? {},
  })
  const feed = useQuery({
    queryKey: ['catalog-releases'],
    retry: false,
    queryFn: async () => {
      client ??= createReleaseClient()
      const snapshot = await client.releases()
      // releases() exposes only coherent, complete snapshots; rejected partial reads have no effects.
      for (const item of snapshot.items) observePublication(cache, item)
      return snapshot
    },
  })
  return { observations: state.data, refetch: feed.refetch, refreshing: feed.isRefetching }
}
