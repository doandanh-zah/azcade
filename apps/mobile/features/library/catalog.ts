import { CATEGORY_IDS, type DeviceGamesList, type SearchQuery } from '@/features/data/types'

export function searchFilters(text: string, slug?: string): SearchQuery {
  return { text: text.trim(), category: CATEGORY_IDS.find((id) => id === slug) }
}

export function visibleGames(list?: DeviceGamesList) {
  return list?.enabled ? list.games : []
}
