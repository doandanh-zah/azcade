import AsyncStorage from '@react-native-async-storage/async-storage'
import { QueryClient } from '@tanstack/react-query'
import { afterEach, expect, it, vi } from 'vitest'
import { createApiClient, DEFAULT_API_BASE, getClient, setClient } from '@/features/data/client'
import { readPreferences, savePreference, updateDeviceGames } from './preferences'

afterEach(async () => {
  vi.restoreAllMocks()
  setClient(undefined)
  await AsyncStorage.clear()
})

it('drops cached titles and stops a stale response even if saving the new choice fails', async () => {
  setClient(createApiClient({ apiBaseUrl: DEFAULT_API_BASE, fetch: vi.fn() }))
  const cache = new QueryClient()
  const queryKey = ['device-games']
  await updateDeviceGames(cache, true)
  const source = getClient().deviceGames
  const titles = await source.list()
  expect(titles).toEqual({ enabled: true, games: [] })
  cache.setQueryData(queryKey, titles)
  let finish = () => {}
  const delayed = new Promise<typeof titles>((resolve) => {
    finish = () => resolve(titles)
  })
  const pending = cache.fetchQuery({ queryKey, queryFn: () => delayed }).catch(() => undefined)
  vi.spyOn(AsyncStorage, 'setItem').mockRejectedValueOnce(new Error('Storage full'))
  await expect(updateDeviceGames(cache, false)).rejects.toThrow('Storage full')
  finish()
  await pending
  expect(cache.getQueryData(queryKey)).toEqual({ enabled: false, games: [] })
  expect(await source.list()).toEqual({ enabled: false, games: [] })
  cache.clear()
})

it('keeps notification toggles local and independent', async () => {
  await savePreference('Achievements', true)
  expect(await readPreferences()).toEqual({ 'Paint reminders': false, 'Season news': false, Achievements: true })
})
