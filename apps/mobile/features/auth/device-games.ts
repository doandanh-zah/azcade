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
  if (!enabled) {
    // Revoke locally and clear stale consent even when persisting the new value fails.
    try {
      await source.setEnabled(false)
    } finally {
      await AsyncStorage.removeItem(preference)
    }
  }
  await AsyncStorage.setItem(preference, String(enabled))
  if (enabled) await source.setEnabled(true)
}
