import AsyncStorage from '@react-native-async-storage/async-storage'
import type { QueryClient } from '@tanstack/react-query'
import { setDeviceGamesEnabled } from '@/features/auth/device-games'

export const notifications = ['Paint reminders', 'Season news', 'Achievements'] as const
export type Preference = (typeof notifications)[number]
const key = (name: Preference) => 'azcade.notifications.' + name

export async function readPreferences() {
  const values = await Promise.all(notifications.map((name) => AsyncStorage.getItem(key(name))))
  return Object.fromEntries(notifications.map((name, index) => [name, values[index] === 'true']))
}

export function savePreference(name: Preference, enabled: boolean) {
  return AsyncStorage.setItem(key(name), String(enabled))
}

export async function updateDeviceGames(cache: QueryClient, enabled: boolean) {
  const queryKey = ['device-games']
  if (!enabled) {
    await cache.cancelQueries({ queryKey })
    cache.setQueryData(queryKey, { enabled: false, games: [] })
  }
  await setDeviceGamesEnabled(enabled)
  if (enabled) await cache.invalidateQueries({ queryKey })
}
