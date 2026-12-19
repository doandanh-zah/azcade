import AsyncStorage from '@react-native-async-storage/async-storage'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { createApiClient, DEFAULT_API_BASE, getClient, setClient } from '@/features/data/client'
import { restoreDeviceGames, setDeviceGamesEnabled } from './device-games'
import { classifyWalletError, completeSiwsSignIn, createAuthApiClient, setAuthApiClient } from './sign-in'

const WALLET = '11111111111111111111111111111111'
const SGT = '22222222222222222222222222222222'
const SIG_BYTES = new Uint8Array(64).fill(7)

const jsonRes = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } })

beforeEach(() => {
  setClient(createApiClient({ apiBaseUrl: DEFAULT_API_BASE, fetch: vi.fn() }))
})

afterEach(async () => {
  setClient(undefined)
  setAuthApiClient(undefined)
  vi.restoreAllMocks()
  await AsyncStorage.clear()
})

it('completes real SIWS challenge, verify and /v1/me flow with M1-BE-03 azc shape (nullable dailyCap)', async () => {
  const fetchMock = vi
    .fn<typeof fetch>()
    .mockResolvedValueOnce(
      jsonRes({ message: 'Sign in to AZCADE', nonce: 'a'.repeat(32), expiresAt: '2026-12-20T00:05:00.000Z' }),
    )
    .mockResolvedValueOnce(
      jsonRes({ token: 'jwt-token', player: { sgtMint: SGT, wallet: WALLET, hasPlayerAccount: false } }),
    )
    .mockResolvedValueOnce(
      jsonRes({
        sgtMint: SGT,
        wallet: WALLET,
        seekerVerified: true,
        displayName: null,
        azc: { balance: 0, earnedToday: 0, dailyCap: null },
        rank: null,
        pixelsSprayed: 0,
        hasSeasonPass: false,
      }),
    )

  const authClient = createAuthApiClient({ baseUrl: DEFAULT_API_BASE, fetch: fetchMock })
  const signMessages = vi.fn(async () => SIG_BYTES)
  const result = await completeSiwsSignIn({ wallet: WALLET, signMessages, authClient })

  expect(result).toMatchObject({
    status: 'authenticated',
    token: 'jwt-token',
    mode: 'create',
    player: {
      sgtMint: SGT,
      wallet: WALLET,
      seekerVerified: true,
      displayName: '[TBD]',
      azc: { balance: 0, earnedToday: 0, dailyCap: null },
      paint: { balance: 0, earnedToday: 0, dailyCap: null },
    },
  })
  expect(signMessages).toHaveBeenCalledTimes(1)
  expect(fetchMock.mock.calls.map(([url]) => url)).toEqual([
    `${DEFAULT_API_BASE}/v1/auth/challenge`,
    `${DEFAULT_API_BASE}/v1/auth/verify`,
    `${DEFAULT_API_BASE}/v1/me`,
  ])
})

it('completes non-SGT SIWS sign-in when /v1/auth/verify and /v1/me return sgtMint null and seekerVerified false', async () => {
  const fetchMock = vi
    .fn<typeof fetch>()
    .mockResolvedValueOnce(
      jsonRes({ message: 'Sign in to AZCADE', nonce: 'b'.repeat(32), expiresAt: '2026-12-20T00:05:00.000Z' }),
    )
    .mockResolvedValueOnce(
      jsonRes({
        token: 'jwt-non-sgt',
        player: { sgtMint: null, wallet: WALLET, seekerVerified: false, hasPlayerAccount: false },
      }),
    )
    .mockResolvedValueOnce(
      jsonRes({
        sgtMint: null,
        wallet: WALLET,
        seekerVerified: false,
        displayName: null,
        azc: { balance: 0, earnedToday: 0, dailyCap: null },
        rank: null,
        pixelsSprayed: 0,
        hasSeasonPass: false,
      }),
    )

  const authClient = createAuthApiClient({ baseUrl: DEFAULT_API_BASE, fetch: fetchMock })
  const result = await completeSiwsSignIn({ wallet: WALLET, signMessages: async () => SIG_BYTES, authClient })

  expect(result).toMatchObject({
    status: 'authenticated',
    token: 'jwt-non-sgt',
    mode: 'create',
    player: {
      sgtMint: null,
      wallet: WALLET,
      seekerVerified: false,
      displayName: '[TBD]',
    },
  })
})

it('rejects inconsistent verification or /v1/me payloads where seekerVerified is true with sgtMint null', async () => {
  const inconsistentVerifyFetch = vi
    .fn<typeof fetch>()
    .mockResolvedValueOnce(
      jsonRes({ message: 'Sign in', nonce: 'c'.repeat(32), expiresAt: '2026-12-20T00:05:00.000Z' }),
    )
    .mockResolvedValueOnce(
      jsonRes({
        token: 'jwt-bad',
        player: { sgtMint: null, wallet: WALLET, seekerVerified: true, hasPlayerAccount: false },
      }),
    )

  const verifyResult = await completeSiwsSignIn({
    wallet: WALLET,
    signMessages: async () => SIG_BYTES,
    authClient: createAuthApiClient({ baseUrl: DEFAULT_API_BASE, fetch: inconsistentVerifyFetch }),
  })
  expect(verifyResult).toEqual({
    status: 'error',
    code: 'INTERNAL',
    message: 'Invalid verification response.',
  })

  const inconsistentMeFetch = vi
    .fn<typeof fetch>()
    .mockResolvedValueOnce(
      jsonRes({ message: 'Sign in', nonce: 'd'.repeat(32), expiresAt: '2026-12-20T00:05:00.000Z' }),
    )
    .mockResolvedValueOnce(
      jsonRes({
        token: 'jwt-ok',
        player: { sgtMint: null, wallet: WALLET, seekerVerified: false, hasPlayerAccount: false },
      }),
    )
    .mockResolvedValueOnce(
      jsonRes({
        sgtMint: null,
        wallet: WALLET,
        seekerVerified: true,
        displayName: null,
        azc: { balance: 0, earnedToday: 0, dailyCap: null },
        rank: null,
        pixelsSprayed: 0,
        hasSeasonPass: false,
      }),
    )

  const meResult = await completeSiwsSignIn({
    wallet: WALLET,
    signMessages: async () => SIG_BYTES,
    authClient: createAuthApiClient({ baseUrl: DEFAULT_API_BASE, fetch: inconsistentMeFetch }),
  })
  expect(meResult).toEqual({
    status: 'error',
    code: 'INTERNAL',
    message: 'Invalid player profile response.',
  })
})

it('fails closed on 409 WALLET_BINDING_CONFLICT from /v1/auth/verify with a clear message', async () => {
  const conflictFetch = vi
    .fn<typeof fetch>()
    .mockResolvedValueOnce(
      jsonRes({ message: 'Sign in', nonce: 'a'.repeat(32), expiresAt: '2026-12-20T00:05:00.000Z' }),
    )
    .mockResolvedValueOnce(
      jsonRes(
        {
          error: {
            code: 'WALLET_BINDING_CONFLICT',
            message: 'Wallet or Seeker Genesis Token is already bound to another account',
          },
        },
        409,
      ),
    )

  const outcome = await completeSiwsSignIn({
    wallet: WALLET,
    signMessages: async () => SIG_BYTES,
    authClient: createAuthApiClient({ baseUrl: DEFAULT_API_BASE, fetch: conflictFetch }),
  })

  expect(outcome).toEqual({
    status: 'error',
    code: 'WALLET_BINDING_CONFLICT',
    message: 'This wallet or Seeker Genesis Token is already bound to another account.',
  })
})

it('fails closed on NO_SGT, API 404, or network failure without falling back to mock success', async () => {
  const noSgtFetch = vi
    .fn<typeof fetch>()
    .mockResolvedValueOnce(
      jsonRes({ message: 'Sign in', nonce: 'a'.repeat(32), expiresAt: '2026-12-20T00:05:00.000Z' }),
    )
    .mockResolvedValueOnce(jsonRes({ error: { code: 'NO_SGT', message: 'Seeker Genesis Token required' } }, 403))

  const noSgt = await completeSiwsSignIn({
    wallet: WALLET,
    signMessages: async () => SIG_BYTES,
    authClient: createAuthApiClient({ baseUrl: DEFAULT_API_BASE, fetch: noSgtFetch }),
  })
  expect(noSgt).toEqual({ status: 'noSeeker' })

  const notMountedFetch = vi.fn<typeof fetch>().mockResolvedValueOnce(jsonRes({ error: { code: 'NOT_FOUND' } }, 404))
  const notMounted = await completeSiwsSignIn({
    wallet: WALLET,
    signMessages: async () => SIG_BYTES,
    authClient: createAuthApiClient({ baseUrl: DEFAULT_API_BASE, fetch: notMountedFetch }),
  })
  expect(notMounted.status).toBe('error')

  const offlineFetch = vi.fn<typeof fetch>().mockRejectedValueOnce(new TypeError('offline'))
  const offline = await completeSiwsSignIn({
    wallet: WALLET,
    signMessages: async () => SIG_BYTES,
    authClient: createAuthApiClient({ baseUrl: DEFAULT_API_BASE, fetch: offlineFetch }),
  })
  expect(offline.status).toBe('error')
})

it('classifies wallet cancellation and missing MWA wallet errors', () => {
  expect(classifyWalletError(new Error('User cancelled request'))).toBe('cancelled')
  expect(classifyWalletError(new Error('No installed wallet app found'))).toBe('unavailable')
  expect(classifyWalletError(new Error('Unexpected failure'))).toBe('error')
})

it.each([true, false])('remembers the local device games choice %s across launches', async (enabled) => {
  expect(await restoreDeviceGames()).toBeNull()
  expect(await getClient().deviceGames.list()).toEqual({ enabled: false, games: [] })
  await setDeviceGamesEnabled(enabled)
  setClient(createApiClient({ apiBaseUrl: DEFAULT_API_BASE, fetch: vi.fn() }))
  expect(await restoreDeviceGames()).toBe(enabled)
  expect(await getClient().deviceGames.list()).toEqual({ enabled, games: [] })
})

it('clears previous consent even when saving Not now fails', async () => {
  await setDeviceGamesEnabled(true)
  vi.spyOn(AsyncStorage, 'setItem').mockRejectedValueOnce(new Error('Storage full'))
  await expect(setDeviceGamesEnabled(false)).rejects.toThrow('Storage full')
  expect(await restoreDeviceGames()).toBeNull()
  expect(await getClient().deviceGames.list()).toEqual({ enabled: false, games: [] })
})
