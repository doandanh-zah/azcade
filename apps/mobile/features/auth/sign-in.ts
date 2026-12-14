import { getClient } from '@/features/data/client'
import { isClientError } from '@/features/data/client-error'

// Mock MWA outcomes for frames 1a to 1j. No wallet requests or signatures leave the app.
export type WalletScenario = 'normal' | 'cancelled' | 'unavailable' | 'noSeeker'
export type SignInStep =
  | 'idle'
  | 'connecting'
  | 'connected'
  | 'signing'
  | 'checking'
  | 'create'
  | 'error'
  | Exclude<WalletScenario, 'normal'>

export async function verifySeeker(scenario: WalletScenario): Promise<SignInStep> {
  try {
    const player = await getClient().getPlayer()
    return scenario === 'noSeeker' || !player.seekerVerified ? 'noSeeker' : 'create'
  } catch (error) {
    return isClientError(error) && error.code === 'NO_SGT' ? 'noSeeker' : 'error'
  }
}
