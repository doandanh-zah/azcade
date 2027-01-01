import { getAuthToken } from '@/features/data/auth-token'
import { getApiBaseUrl } from '@/features/data/client'
import { ClientError, toHttpFailure } from '@/features/data/client-error'

export interface GameHandoff {
  code: string
  deepLinkUri: string
  expiresAt: string
}

/** Creates a short-lived game-bound code. Never put the player bearer in a game intent. */
export async function createGameHandoff(
  gameSlug: string,
  purpose: 'auth' | 'checkout' = 'auth',
  payload?: unknown,
  fetchFn: typeof fetch = globalThis.fetch,
): Promise<GameHandoff> {
  const token = getAuthToken()
  if (!token) throw new ClientError('UNAUTHORIZED', 'Sign in before opening an SDK game.')
  if (!gameSlug.trim()) throw new ClientError('BAD_REQUEST', 'Game slug is required.')
  let response: Response
  try {
    response = await fetchFn(new URL('v1/handoff/create', getApiBaseUrl()).toString(), {
      method: 'POST',
      headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ gameSlug, purpose, ...(payload === undefined ? {} : { payload }) }),
      credentials: 'omit',
      redirect: 'error',
      cache: 'no-store',
    })
  } catch {
    throw new ClientError('NETWORK', 'Could not create game handoff.')
  }
  const http = toHttpFailure(response)
  if (!response.ok) throw new ClientError('INTERNAL', `Game handoff unavailable (${response.status}).`, http)
  // A parse error can quote the body, which may hold the code, so it is never rethrown.
  const result: unknown = await response.json().catch(() => null)
  if (
    typeof result !== 'object' ||
    result === null ||
    !('code' in result) ||
    !('deepLinkUri' in result) ||
    !('expiresAt' in result) ||
    typeof result.code !== 'string' ||
    !/^[a-f0-9]{64}$/.test(result.code) ||
    typeof result.deepLinkUri !== 'string' ||
    typeof result.expiresAt !== 'string' ||
    !Number.isFinite(Date.parse(result.expiresAt)) ||
    Date.parse(result.expiresAt) <= Date.now()
  ) {
    throw new ClientError('INTERNAL', 'Invalid game handoff response.', http)
  }
  return { code: result.code, deepLinkUri: result.deepLinkUri, expiresAt: result.expiresAt }
}
