import { getBase58Decoder } from '@solana/kit'
import { getApiBaseUrl, normalizeApiBaseUrl, parsePlayerResponse } from '@/features/data/client'
import { ClientError, isClientError } from '@/features/data/client-error'
import type { ClientErrorCode, Player } from '@/features/data/types'

export type SignInStep =
  | 'idle'
  | 'connecting'
  | 'connected'
  | 'signing'
  | 'checking'
  | 'create'
  | 'error'
  | 'cancelled'
  | 'unavailable'
  | 'noSeeker'

export interface AuthChallenge {
  message: string
  nonce: string
  expiresAt: string
}

export interface AuthVerifyResult {
  token: string
  player: {
    sgtMint: string | null
    wallet: string
    seekerVerified?: boolean
    hasPlayerAccount: boolean
  }
}

export interface AuthApiClient {
  requestChallenge(wallet: string): Promise<AuthChallenge>
  verifySignature(proof: { wallet: string; message: string; signature: string }): Promise<AuthVerifyResult>
  getMe(token: string): Promise<Player>
}

export type SiwsSignInOutcome =
  | { status: 'authenticated'; token: string; mode: 'create' | 'returning'; player: Player }
  | { status: 'noSeeker' }
  | { status: 'cancelled' }
  | { status: 'error'; message: string; code?: ClientErrorCode }

const AUTH_ERROR_CODES = new Set<string>([
  'BAD_REQUEST',
  'UNAUTHORIZED',
  'NO_SGT',
  'FORBIDDEN',
  'NOT_FOUND',
  'WALLET_BINDING_CONFLICT',
  'RATE_LIMITED',
  'INTERNAL',
  'NETWORK',
])

const isObject = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value)

const isNonEmptyString = (value: unknown): value is string => typeof value === 'string' && value.trim().length > 0

async function mapAuthHttpError(res: Response): Promise<ClientError> {
  let code: ClientErrorCode | null = null
  let message = `Authentication request failed (${res.status}).`
  try {
    const body: unknown = await res.json()
    if (isObject(body) && isObject(body.error)) {
      if (typeof body.error.code === 'string' && AUTH_ERROR_CODES.has(body.error.code)) {
        code = body.error.code as ClientErrorCode
      }
      if (isNonEmptyString(body.error.message)) message = body.error.message
    }
  } catch {}
  if (!code) {
    if (res.status === 400) code = 'BAD_REQUEST'
    else if (res.status === 401) code = 'UNAUTHORIZED'
    else if (res.status === 403) code = 'FORBIDDEN'
    else if (res.status === 404) code = 'NOT_FOUND'
    else if (res.status === 409) code = 'WALLET_BINDING_CONFLICT'
    else if (res.status === 429) code = 'RATE_LIMITED'
    else code = 'INTERNAL'
  }
  return new ClientError(code, message)
}

export function createAuthApiClient(options: { baseUrl: string; fetch?: typeof fetch }): AuthApiClient {
  const baseUrl = normalizeApiBaseUrl(options.baseUrl)
  const fetchFn = options.fetch ?? globalThis.fetch

  async function requestJson(
    path: string,
    method: 'GET' | 'POST',
    opts?: { body?: Record<string, unknown>; token?: string },
  ): Promise<unknown> {
    const headers: Record<string, string> = { Accept: 'application/json' }
    if (opts?.body) headers['Content-Type'] = 'application/json'
    if (opts?.token) headers.Authorization = `Bearer ${opts.token}`
    let res: Response
    try {
      res = await fetchFn(new URL(path, baseUrl).toString(), {
        method,
        headers,
        body: opts?.body ? JSON.stringify(opts.body) : undefined,
        credentials: 'omit',
        redirect: 'error',
        cache: 'no-store',
      })
    } catch {
      throw new ClientError('NETWORK', 'Unable to reach the authentication server.')
    }
    if (!res.ok) throw await mapAuthHttpError(res)
    try {
      return await res.json()
    } catch {
      throw new ClientError('INTERNAL', 'Invalid authentication response.')
    }
  }

  return {
    async requestChallenge(wallet) {
      if (!isNonEmptyString(wallet)) throw new ClientError('BAD_REQUEST', 'Wallet address is required.')
      const payload = await requestJson('v1/auth/challenge', 'POST', { body: { wallet } })
      if (
        !isObject(payload) ||
        !isNonEmptyString(payload.message) ||
        !isNonEmptyString(payload.nonce) ||
        !isNonEmptyString(payload.expiresAt)
      ) {
        throw new ClientError('INTERNAL', 'Invalid challenge response.')
      }
      return { message: payload.message, nonce: payload.nonce, expiresAt: payload.expiresAt }
    },
    async verifySignature(proof) {
      if (!isNonEmptyString(proof.wallet) || !isNonEmptyString(proof.message) || !isNonEmptyString(proof.signature)) {
        throw new ClientError('BAD_REQUEST', 'Incomplete sign-in proof.')
      }
      const payload = await requestJson('v1/auth/verify', 'POST', { body: proof })
      if (!isObject(payload) || !isNonEmptyString(payload.token) || !isObject(payload.player)) {
        throw new ClientError('INTERNAL', 'Invalid verification response.')
      }
      const { sgtMint: rawSgtMint, wallet, seekerVerified, hasPlayerAccount } = payload.player
      const sgtMint = isNonEmptyString(rawSgtMint) ? rawSgtMint : null
      if (
        (rawSgtMint !== null && sgtMint === null) ||
        !isNonEmptyString(wallet) ||
        (seekerVerified !== undefined && typeof seekerVerified !== 'boolean') ||
        (seekerVerified === true && sgtMint === null) ||
        typeof hasPlayerAccount !== 'boolean'
      ) {
        throw new ClientError('INTERNAL', 'Invalid verification response.')
      }
      return {
        token: payload.token,
        player: {
          sgtMint,
          wallet,
          ...(typeof seekerVerified === 'boolean' ? { seekerVerified } : {}),
          hasPlayerAccount,
        },
      }
    },
    async getMe(token) {
      if (!isNonEmptyString(token)) throw new ClientError('UNAUTHORIZED', 'Session token is required.')
      const payload = await requestJson('v1/me', 'GET', { token })
      return parsePlayerResponse(payload)
    },
  }
}

let authApiClient: AuthApiClient | undefined

export function getAuthApiClient(): AuthApiClient {
  authApiClient ??= createAuthApiClient({ baseUrl: getApiBaseUrl() })
  return authApiClient
}

export function setAuthApiClient(next: AuthApiClient | undefined): void {
  authApiClient = next
}

export function signInFailure(error: unknown): 'noSeeker' | 'error' {
  return isClientError(error) && error.code === 'NO_SGT' ? 'noSeeker' : 'error'
}

export function classifyWalletError(error: unknown): 'cancelled' | 'unavailable' | 'error' {
  const text = error instanceof Error ? `${error.name} ${error.message}`.toLowerCase() : String(error).toLowerCase()
  if (text.includes('cancel') || text.includes('declin') || text.includes('reject')) return 'cancelled'
  if (
    text.includes('not found') ||
    text.includes('no wallet') ||
    text.includes('unavailable') ||
    text.includes('no installed')
  ) {
    return 'unavailable'
  }
  return 'error'
}

export async function completeSiwsSignIn(params: {
  wallet: string
  signMessages: (message: Uint8Array) => Promise<Uint8Array>
  authClient?: AuthApiClient
  onSigning?: () => void
  onChecking?: () => void
}): Promise<SiwsSignInOutcome> {
  const client = params.authClient ?? getAuthApiClient()
  try {
    const challenge = await client.requestChallenge(params.wallet)
    params.onSigning?.()
    let signatureBytes: Uint8Array
    try {
      signatureBytes = await params.signMessages(new TextEncoder().encode(challenge.message))
    } catch (walletError) {
      const kind = classifyWalletError(walletError)
      if (kind === 'cancelled') return { status: 'cancelled' }
      return { status: 'error', message: 'Wallet signature failed. Try again.' }
    }
    params.onChecking?.()
    const signature = getBase58Decoder().decode(signatureBytes)
    const verified = await client.verifySignature({
      wallet: params.wallet,
      message: challenge.message,
      signature,
    })
    if (verified.player.wallet !== params.wallet) {
      return { status: 'error', message: 'Verified wallet does not match the connected wallet.' }
    }
    const me = await client.getMe(verified.token)
    if (me.wallet !== params.wallet) {
      return { status: 'error', message: 'Player profile wallet mismatch.' }
    }
    return {
      status: 'authenticated',
      token: verified.token,
      mode: verified.player.hasPlayerAccount ? 'returning' : 'create',
      player: me,
    }
  } catch (error) {
    if (signInFailure(error) === 'noSeeker') return { status: 'noSeeker' }
    if (isClientError(error) && error.code === 'WALLET_BINDING_CONFLICT') {
      return {
        status: 'error',
        code: 'WALLET_BINDING_CONFLICT',
        message: 'This wallet or Seeker Genesis Token is already bound to another account.',
      }
    }
    const message = isClientError(error) ? error.message : 'Check your connection and try again.'
    return { status: 'error', code: isClientError(error) ? error.code : undefined, message }
  }
}
