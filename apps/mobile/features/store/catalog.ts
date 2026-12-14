import type { ImageSource } from 'expo-image'
import { Image } from 'react-native'
import { mockArt } from './mock-art'
import { type Href, router, useSitemap } from 'expo-router'
import type { Game, ImageRef, PaidPrice } from '../data/types'
import { colors } from '@/theme'

// Only push screens present in this build while the sibling tabs land.
export function useStoreLink() {
  const routes = useSitemap()?.children
  return (path: string, slug?: string) => {
    if (routes?.some((route) => route.href === path))
      return () => router.push({ pathname: path, params: slug ? { slug } : {} } as Href)
  }
}

export function imageSource(image?: ImageRef): ImageSource | undefined {
  if (!image) return
  if (image.kind === 'url') return { uri: image.url }
  const asset = mockArt[image.key]
  return asset === undefined ? undefined : Image.resolveAssetSource(asset)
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
