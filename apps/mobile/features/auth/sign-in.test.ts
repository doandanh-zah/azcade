import AsyncStorage from '@react-native-async-storage/async-storage'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { getClient, setClient } from '@/features/data/client'
import { ClientError } from '@/features/data/client-error'
import { createMockClient } from '@/features/data/mock/mock-client'
import { restoreDeviceGames, setDeviceGamesEnabled } from './device-games'
import { verifySeeker } from './sign-in'

beforeEach(() => setClient(createMockClient({ latencyMs: 0 })))
afterEach(async () => {
  setClient(undefined)
  await AsyncStorage.clear()
})

it('allows player creation only after a Seeker check', async () => {
  expect(await verifySeeker('normal')).toBe('create')
  expect(await verifySeeker('noSeeker')).toBe('noSeeker')
  vi.spyOn(getClient(), 'getPlayer')
    .mockRejectedValueOnce(new ClientError('NO_SGT', 'No Seeker'))
    .mockRejectedValueOnce(new ClientError('NETWORK', 'Offline'))
  expect(await verifySeeker('normal')).toBe('noSeeker')
  expect(await verifySeeker('normal')).toBe('error')
})

it.each([true, false])('remembers the local device games choice %s across launches', async (enabled) => {
  expect(await restoreDeviceGames()).toBeNull()
  expect(await getClient().deviceGames.list()).toEqual({ enabled: false, games: [] })
  await setDeviceGamesEnabled(enabled)
  setClient(createMockClient({ latencyMs: 0 }))
  expect(await restoreDeviceGames()).toBe(enabled)
  expect((await getClient().deviceGames.list()).enabled).toBe(enabled)
})

it('clears previous consent even when saving Not now fails', async () => {
  await setDeviceGamesEnabled(true)
  vi.spyOn(AsyncStorage, 'setItem').mockRejectedValueOnce(new Error('Storage full'))
  await expect(setDeviceGamesEnabled(false)).rejects.toThrow('Storage full')
  expect(await restoreDeviceGames()).toBeNull()
  expect(await getClient().deviceGames.list()).toEqual({ enabled: false, games: [] })
})
