import AsyncStorage from '@react-native-async-storage/async-storage'
import { Image } from 'expo-image'
import { useEffect, useState } from 'react'
import type { Game, ImageRef } from '@/features/data/types'
import type { DiscoveredAzcadeGame } from '@/features/install/apk-installer'
import { matchesInstalledGame } from '@/features/install/use-apk-install'

const key = 'azcade.installedArtwork.v1'
const limit = 48
type Artwork = Pick<Game, 'name'> & Partial<Pick<Game, 'icon' | 'keyArt'>>

// Only public artwork served by the Lobby site. Never retain arbitrary catalog URLs.
function publicImage(value: unknown): ImageRef | undefined {
  if (typeof value !== 'string' || value.length > 512) return
  if (/^https:\/\/azcade\.zahdoan\.space\/assets\/games\/[\w-]+\/[\w-]+\.(?:png|jpe?g|webp)$/.test(value))
    return { kind: 'url', url: value }
}

function identity(entry: DiscoveredAzcadeGame) {
  return JSON.stringify([entry.gameId, entry.packageName, entry.publishedRevisionId])
}

function parse(raw: string | null): Map<string, Artwork> {
  const items = new Map<string, Artwork>()
  if (!raw || raw.length > 131072) return items
  const rows: unknown = JSON.parse(raw)
  if (!Array.isArray(rows)) return items
  for (const row of rows.slice(0, limit)) {
    if (!Array.isArray(row)) continue
    const [id, name, icon, cover] = row
    if (typeof id === 'string' && typeof name === 'string' && name.trim() && name.length <= 160)
      items.set(id, { name, icon: publicImage(icon), keyArt: publicImage(cover) })
  }
  return items
}

export function useInstalledCards(entries?: DiscoveredAzcadeGame[], games?: Game[]) {
  const [stored, setStored] = useState(new Map<string, Artwork>())
  useEffect(() => {
    if (!entries) return
    if (!games && entries.length) {
      let current = true
      void AsyncStorage.getItem(key)
        .then(parse)
        .then((items) => {
          if (current) setStored(items)
        })
        .catch(() => undefined)
      return () => {
        current = false
      }
    }

    const urls = new Set<string>()
    const rows: string[][] = []
    for (const entry of entries) {
      const game = games?.find((candidate) => matchesInstalledGame(candidate, entry))
      if (!game) continue
      const icon = publicImage(game.icon?.url)?.url
      const cover = publicImage(game.keyArt?.url)?.url
      if (icon) urls.add(icon)
      if (cover) urls.add(cover)
      rows.push([identity(entry), game.name.slice(0, 160), icon ?? '', cover ?? ''])
      if (rows.length === limit) break
    }
    void AsyncStorage.setItem(key, JSON.stringify(rows)).catch(() => undefined)
    if (urls.size) void Image.prefetch([...urls], 'disk').catch(() => undefined)
  }, [entries, games])

  // The snapshot supplies only labels and images. Each card and launch target still
  // comes from device discovery, and only a catalog match can open game details.
  return (entries ?? []).map((entry) => {
    const game = games?.find((candidate) => matchesInstalledGame(candidate, entry))
    const art = games ? game : stored.get(identity(entry))
    return { entry, game, art, packageName: entry.packageName ?? game?.packageName }
  })
}
