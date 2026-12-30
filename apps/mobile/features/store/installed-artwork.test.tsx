import { useEffect } from 'react'
import AsyncStorage from '@react-native-async-storage/async-storage'
import { cleanup, render, waitFor } from '@testing-library/react-native'
import { Image } from 'expo-image'
import { afterEach, expect, it, vi } from 'vitest'
import type { Game } from '@/features/data/types'
import type { DiscoveredAzcadeGame } from '@/features/install/apk-installer'
import { useInstalledCards } from './installed-artwork'

vi.mock('expo-image', () => ({ Image: { prefetch: vi.fn(async () => true) } }))

const key = 'azcade.installedArtwork.v1'
const entry: DiscoveredAzcadeGame = { gameId: 'qa', packageName: 'com.azcade.qa', source: 'packageInstaller' }
const root = 'https://azcade.zahdoan.space/assets/games/qa-fixtures/'
const game: Game = {
  id: 'qa',
  name: 'Example',
  description: 'test',
  category: 'puzzle',
  themeKey: 'default',
  maker: 'Studio',
  icon: { kind: 'url', url: root + 'icon.png' },
  keyArt: { kind: 'url', url: root + 'key-art.png' },
  screenshots: [],
  installed: false,
  owned: true,
  paintPerRound: 0,
  price: { kind: 'free' },
}

let result: ReturnType<typeof useInstalledCards>
function Probe({ entries, games }: { entries: DiscoveredAzcadeGame[]; games?: Game[] }) {
  const cards = useInstalledCards(entries, games)
  useEffect(() => {
    result = cards
  }, [cards])
  return null
}
afterEach(async () => {
  await cleanup()
  await AsyncStorage.clear()
  vi.clearAllMocks()
})

it('restores only installed presentation on a cold start, without restoring game actions or removed cards', async () => {
  const online = await render(
    <Probe entries={[entry]} games={[game, { ...game, id: 'other', name: 'Not installed' }]} />,
  )
  expect(Image.prefetch).toHaveBeenCalledWith([game.icon.url, game.keyArt.url], 'disk')
  expect(await AsyncStorage.getItem(key)).not.toContain('Not installed')
  await online.unmount()
  const cold = await render(<Probe entries={[entry]} />)
  await waitFor(() => expect(result[0].art).toEqual({ name: game.name, icon: game.icon, keyArt: game.keyArt }))
  expect(result[0].game).toBeUndefined()
  expect(result[0].packageName).toBe(entry.packageName)
  await cold.rerender(<Probe entries={[{ ...entry, packageName: 'org.example.other' }]} />)
  expect(result[0].art).toBeUndefined()
  await cold.rerender(<Probe entries={[]} />)
  expect(result).toEqual([])
  expect(await AsyncStorage.getItem(key)).toBe('[]')
})

it('excludes private origins and signed URLs on both write and read', async () => {
  const signed = game.icon.url + '?signature=private'
  const remote = 'https://other.invalid/image.png'
  const online = await render(
    <Probe
      entries={[entry]}
      games={[{ ...game, icon: { kind: 'url', url: signed }, keyArt: { kind: 'url', url: remote } }]}
    />,
  )
  expect(Image.prefetch).not.toHaveBeenCalled()
  const raw = await AsyncStorage.getItem(key)
  expect(raw).not.toContain('https:')
  await online.unmount()
  const rows = JSON.parse(raw!)
  rows[0][2] = signed
  rows[0][3] = remote
  await AsyncStorage.setItem(key, JSON.stringify(rows))
  await render(<Probe entries={[entry]} />)
  await waitFor(() => expect(result[0].art?.name).toBe('Example'))
  expect(result[0].art?.icon).toBeUndefined()
  expect(result[0].art?.keyArt).toBeUndefined()
})

it('ignores damaged data without losing native entries', async () => {
  await AsyncStorage.setItem(key, '{')
  await render(<Probe entries={[entry]} />)
  expect(result[0].art).toBeUndefined()
  expect(result[0].entry).toBe(entry)
})
