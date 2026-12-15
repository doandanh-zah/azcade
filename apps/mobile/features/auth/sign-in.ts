import AsyncStorage from '@react-native-async-storage/async-storage'
import { getClient } from '@/features/data/client'
import { isClientError } from '@/features/data/client-error'

// Mock MWA outcomes for frames 1a to 1j. No wallet requests or signatures leave the app.
export type WalletScenario = 'normal' | 'cancelled' | 'unavailable' | 'noSeeker'
export type SignInStep =
  'idle' | 'connecting' | 'connected' | 'signing' | 'checking' | 'create' | 'error' | Exclude<WalletScenario, 'normal'>

// One mock player per install. This flag only controls the creation prompt, never verification.
export const mockPlayerCreated = 'azcade.mock.playerCreated'
export const ineligibleWallet = 'mock-wallet-no-sgt'

export function signInFailure(error: unknown) {
  return isClientError(error) && error.code === 'NO_SGT' ? 'noSeeker' : 'error'
}

export async function verifySeeker(wallet: string) {
  try {
    const player = await getClient().getPlayer()
    if (!player.seekerVerified || wallet === ineligibleWallet) return 'noSeeker'
    if (player.wallet !== wallet) return 'error'
    return (await AsyncStorage.getItem(mockPlayerCreated)) === 'true' ? 'returning' : 'create'
  } catch (error) {
    return signInFailure(error)
  }
}
