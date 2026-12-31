import type { CuratedDiscovery } from '../data/discovery'
import type { Game } from '../data/types'

/** Join only current catalog slugs. Curation never creates a catalog game. */
export function discoverySections(source: CuratedDiscovery | undefined, games: Game[]) {
  const bySlug = new Map(games.map((game) => [game.id, game]))
  const rows = (slugs: string[]) => slugs.flatMap((slug) => (bySlug.has(slug) ? [bySlug.get(slug)!] : []))
  const collections =
    source?.availability === 'available'
      ? source
          .collections!.map((collection) => ({ ...collection, games: rows(collection.gameSlugs) }))
          .filter((collection) => collection.games.length)
      : []
  const weekend = collections
    .filter((collection) => collection.kind === 'weekendPicks')
    .flatMap((collection) => collection.games)
  const seen = new Set<string>()
  const weekendPicks = weekend.filter((game) => !seen.has(game.id) && !!seen.add(game.id)).map((game) => ({ game }))
  const story =
    source?.availability === 'available'
      ? source.stories!.find((entry) => entry.artwork && rows(entry.gameSlugs).length)
      : undefined
  return { collections, weekendPicks, story, storyGame: story ? rows(story.gameSlugs)[0] : undefined }
}
