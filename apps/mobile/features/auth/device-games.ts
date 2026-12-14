import AsyncStorage from '@react-native-async-storage/async-storage'
import { getClient } from '@/features/data/client'

const preference = 'azcade.deviceGames.enabled'

/** Restore before Home. An absent or invalid choice means ask, with access off. */
export async function restoreDeviceGames() {
  const value = await AsyncStorage.getItem(preference)
  await getClient().deviceGames.setEnabled(value === 'true')
  return value === 'true' || value === 'false' ? value === 'true' : null
}

export async function setDeviceGamesEnabled(enabled: boolean) {
  const source = getClient().deviceGames
  // Never grant access if the user choice could not be persisted.
  if (!enabled) await source.setEnabled(false)
  await AsyncStorage.setItem(preference, String(enabled))
  if (enabled) await source.setEnabled(true)
}
