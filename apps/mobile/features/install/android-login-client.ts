import { getApiBaseUrl } from '@/features/data/client'

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
const HEX_64 = /^[0-9a-f]{64}$/
const ANDROID_PACKAGE = /^[A-Za-z][A-Za-z0-9_]*(\.[A-Za-z][A-Za-z0-9_]*)+$/
const RESULT_URI = /^azcade-game:\/\/[a-z0-9]+(?:-[a-z0-9]+)*\/login-result$/
const BRIDGE_CLASS = 'com.azcade.sdk.LoginBridgeActivity'
const TRANSPORT = 'activity-result-v1'

export interface AndroidLoginRegistration {
  gameId: string
  registrationVersion: number
  status: 'active'
  displayName: string
  androidPackageName: string
  androidSigningCertificateSha256: string
  callerActivityClass: typeof BRIDGE_CLASS
  callbackTransport: typeof TRANSPORT
  callbackDataUri: string
  publishedRevisionId: string
  evidenceRevisionId: string
  evidenceApkSha256: string
  verifiedAt: string
}

type ErrorCode =
  | 'BAD_REQUEST'
  | 'UNAUTHORIZED'
  | 'FORBIDDEN'
  | 'NOT_FOUND'
  | 'LOGIN_REGISTRATION_CHANGED'
  | 'SDK_NOT_CONFIGURED'
  | 'INTERNAL'
  | 'NETWORK'

export class AndroidLoginClientError extends Error {
  constructor(
    readonly code: ErrorCode,
    readonly status?: number,
  ) {
    super(`Android login request failed: ${code}.`)
    this.name = 'AndroidLoginClientError'
  }
}

const ERRORS: Partial<Record<number, ErrorCode>> = {
  400: 'BAD_REQUEST',
  401: 'UNAUTHORIZED',
  403: 'FORBIDDEN',
  404: 'NOT_FOUND',
  409: 'LOGIN_REGISTRATION_CHANGED',
  503: 'SDK_NOT_CONFIGURED',
}

interface AndroidLoginRequest {
  gameId: string
  playerBearer: string
  signal?: AbortSignal
}

function isObject(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
}

function matches(value: unknown, pattern: RegExp): value is string {
  return typeof value === 'string' && pattern.test(value)
}

function isVersion(value: unknown): value is number {
  return typeof value === 'number' && Number.isSafeInteger(value) && value > 0
}

function timestamp(value: unknown): value is string {
  return typeof value === 'string' && /^\d{4}-\d\d-\d\dT/.test(value) && Number.isFinite(Date.parse(value))
}

function validateRegistration(value: unknown, gameId: string): AndroidLoginRegistration {
  if (
    !isObject(value) ||
    value.gameId !== gameId ||
    value.status !== 'active' ||
    !isVersion(value.registrationVersion) ||
    typeof value.displayName !== 'string' ||
    !value.displayName.trim() ||
    value.displayName.length > 200 ||
    !matches(value.androidPackageName, ANDROID_PACKAGE) ||
    !matches(value.androidSigningCertificateSha256, HEX_64) ||
    value.callerActivityClass !== BRIDGE_CLASS ||
    value.callbackTransport !== TRANSPORT ||
    !matches(value.callbackDataUri, RESULT_URI) ||
    !matches(value.publishedRevisionId, UUID) ||
    value.evidenceRevisionId !== value.publishedRevisionId ||
    !matches(value.evidenceApkSha256, HEX_64) ||
    !timestamp(value.verifiedAt)
  ) {
    throw new AndroidLoginClientError('INTERNAL')
  }

  return {
    gameId,
    registrationVersion: value.registrationVersion,
    status: value.status,
    displayName: value.displayName,
    androidPackageName: value.androidPackageName,
    androidSigningCertificateSha256: value.androidSigningCertificateSha256,
    callerActivityClass: value.callerActivityClass,
    callbackTransport: value.callbackTransport,
    callbackDataUri: value.callbackDataUri,
    publishedRevisionId: value.publishedRevisionId,
    evidenceRevisionId: value.evidenceRevisionId,
    evidenceApkSha256: value.evidenceApkSha256,
    verifiedAt: value.verifiedAt,
  }
}

/** Transport only. The future Activity owns caller trust, consent and session revalidation. */
export function createAndroidLoginClient(fetchFn: typeof fetch = globalThis.fetch) {
  async function request(
    path: string,
    input: AndroidLoginRequest,
    expectedStatus: number,
    body?: Record<string, unknown>,
  ): Promise<unknown> {
    if (!/^\S+$/.test(input.playerBearer)) throw new AndroidLoginClientError('UNAUTHORIZED')
    const url = new URL(path, getApiBaseUrl()).toString()

    let response: Response
    try {
      response = await fetchFn(url, {
        method: body ? 'POST' : 'GET',
        headers: {
          Authorization: `Bearer ${input.playerBearer}`,
          ...(body && { 'Content-Type': 'application/json' }),
        },
        body: body ? JSON.stringify(body) : undefined,
        credentials: 'omit',
        redirect: 'error',
        cache: 'no-store',
        signal: input.signal,
      })
    } catch {
      throw new AndroidLoginClientError('NETWORK')
    }
    if (response.redirected || (response.url && response.url !== url)) {
      throw new AndroidLoginClientError('NETWORK')
    }
    if (response.status !== expectedStatus) {
      throw new AndroidLoginClientError(ERRORS[response.status] ?? 'INTERNAL', response.status)
    }
    try {
      return await response.json()
    } catch {
      throw new AndroidLoginClientError('INTERNAL', response.status)
    }
  }

  return {
    async readRegistration(input: AndroidLoginRequest): Promise<AndroidLoginRegistration> {
      if (!matches(input.gameId, UUID)) throw new AndroidLoginClientError('BAD_REQUEST')
      const gameId = input.gameId.toLowerCase()
      const result = await request(`v1/sdk/android-registration/${gameId}`, input, 200)
      return validateRegistration(result, gameId)
    },

    async createHandoff(input: AndroidLoginRequest & { registrationVersion: number; loginState: string }) {
      if (!matches(input.gameId, UUID) || !isVersion(input.registrationVersion) || !matches(input.loginState, HEX_64)) {
        throw new AndroidLoginClientError('BAD_REQUEST')
      }

      const result = await request('v1/handoff/create', input, 201, {
        gameId: input.gameId.toLowerCase(),
        purpose: 'auth',
        payload: { loginState: input.loginState },
        androidLogin: { protocolVersion: 1, registrationVersion: input.registrationVersion },
      })
      if (
        !isObject(result) ||
        !matches(result.code, HEX_64) ||
        !timestamp(result.expiresAt) ||
        Date.parse(result.expiresAt) <= Date.now()
      ) {
        throw new AndroidLoginClientError('INTERNAL')
      }

      // v36 also returns a legacy deepLinkUri. Do not publish it to any caller.
      return { code: result.code, expiresAt: result.expiresAt }
    },
  }
}
