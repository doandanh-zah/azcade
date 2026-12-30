import type { QueryClient } from '@tanstack/react-query'
import type { ImageSource } from 'expo-image'
import { type Href, router, useSitemap } from 'expo-router'
import { CATEGORY_IDS, TBD, type Game, type ImageRef, type PaidPrice, type Player } from '../data/types'
import { colors } from '@/theme'
import { STAGE1_CATEGORY_LABELS } from './stage1-adapter'

export function profileInitial(cache: QueryClient) {
  const player = cache.getQueryData<Player>(['player'])
  if (!player) return undefined
  const name = player.displayName?.trim()
  return name && name !== TBD ? [...name][0]?.toUpperCase() : player.seekerVerified ? 'S' : 'P'
}

export type BrowseFormat = 'all' | 'inApp' | 'install'

/** Only categories with published games are useful destinations. */
export function catalogCategories(games: Game[]) {
  return CATEGORY_IDS.flatMap((id) => {
    const gameCount = games.filter((game) => game.category === id).length
    return gameCount ? [{ id, name: STAGE1_CATEGORY_LABELS[id], gameCount }] : []
  })
}

// Only push screens present in this build.
export function useStoreLink() {
  const routes = useSitemap()?.children
  return (path: string, slug?: string) => {
    if (routes?.some((route) => route.href === path))
      return () => router.push({ pathname: path, params: slug ? { slug } : {} } as Href)
  }
}

export function imageSource(image?: ImageRef): ImageSource | undefined {
  if (!image || image.kind !== 'url') return
  return { uri: image.url }
}

export function gameArt(game: Game) {
  const palette = colors.game[game.themeKey as keyof typeof colors.game]
  return {
    icon: imageSource(game.icon),
    screenshot: imageSource(game.screenshots[0]),
    colors: typeof palette === 'object' ? palette : colors.game.cometCourier,
  }
}

export function formatPrice({ amount, currency }: PaidPrice) {
  const scale = currency === 'USDC' ? 6 : 9
  const digits = amount.padStart(scale + 1, '0')
  const fraction = digits.slice(-scale).replace(/0+$/, '')
  return `${digits.slice(0, -scale)}${fraction ? '.' + fraction : ''} ${currency}`
}
