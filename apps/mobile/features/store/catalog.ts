import type { QueryClient } from '@tanstack/react-query'
import type { ImageSource } from 'expo-image'
import { type Href, router, useSitemap } from 'expo-router'
import { TBD, type Game, type ImageRef, type PaidPrice, type Player } from '../data/types'
import { colors } from '@/theme'

export function profileInitial(cache: QueryClient) {
  const name = cache.getQueryData<Player>(['player'])?.displayName?.trim()
  return name && name !== TBD ? [...name][0]?.toUpperCase() : undefined
}

export type BrowseFormat = 'all' | 'inApp' | 'install'

export function gamesForFormat(games: Game[], format: BrowseFormat) {
  // Both catalog DTOs currently distribute APKs. M1 resolves package metadata only on download.
  return format === 'inApp' ? [] : games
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
