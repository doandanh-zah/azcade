import postgres from 'postgres'
import {
  type AdminRole,
  createAdminReviewRepository,
} from '../../admin/review/postgres.ts'
import type {
  AdminPrincipal,
  AdminReviewHttpOptions,
} from '../../admin/review/routes.ts'
import { createApp, readEnvironment } from '../../app.ts'
import { createAuth } from '../../auth/core.ts'
import {
  createHeliusSgtVerifier,
  readHeliusSgtConfig,
} from '../../auth/helius-sgt.ts'
import { createPlayerPostgresStore } from '../../auth/postgres.ts'
import type { PlayerAuthHttpOptions } from '../../auth/routes.ts'
import { createCatalogRepository } from '../../catalog/postgres.ts'
import type { CatalogHttpOptions } from '../../catalog/routes.ts'
import { createReleaseRepository } from '../../catalog/releases-postgres.ts'
import type { ReleaseHttpOptions } from '../../catalog/releases.ts'
import { createDetailsRepository } from '../../catalog/details-postgres.ts'
import type { DetailsHttpOptions } from '../../catalog/details.ts'
import { createDiscoveryRepository } from '../../catalog/discovery-postgres.ts'
import type { DiscoveryHttpOptions } from '../../catalog/discovery.ts'
import { createCheckoutRepository } from '../../checkout/postgres.ts'
import type { CheckoutHttpOptions } from '../../checkout/routes.ts'
import { isValidPublicKey } from '../../checkout/solana-tx.ts'
import { createSdkPostgresRepository } from '../../sdk/postgres.ts'
import type { SdkHttpOptions } from '../../sdk/routes.ts'
import {
  createPrivyIdentityStore,
  type PrivyIdentityStore,
} from '../privy/postgres.ts'
import {
  createPrivyVerifier,
  PrivyAuthError,
  type PrivyTokenVerifier,
} from '../privy/verify.ts'
import { createR2Repository } from '../r2/postgres.ts'
import { createR2HeadVerifier, type R2HttpOptions } from '../r2/routes.ts'
import {
  createR2Signer,
  type R2Config,
  type R2Signer,
  readR2Config,
} from '../r2/signer.ts'
import { createRevisionRepository } from '../revisions/postgres.ts'
import type { RevisionHttpOptions } from '../revisions/routes.ts'
import { AuthError, createBuilderAuth } from './core.ts'
import {
  createPostgresStore,
  type DatabaseDiagnostic,
  postgresConnectionConfig,
} from './postgres.ts'
import type { BuilderHttpOptions } from './routes.ts'

const ADMIN_JWT_ISSUER = 'https://azcade.fun/admin'
const ADMIN_JWT_AUDIENCE = 'azcade-admin'
const ADMIN_JWT_MAX_BYTES = 8192
const ADMIN_JWT_CLOCK_SKEW_SEC = 30
const BEARER_PATTERN = /^Bearer ([^\s]+)$/
const BASE64URL_PATTERN = /^[A-Za-z0-9_-]+$/
const UUID_PATTERN =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/
const DEMO_UUID_PATTERN =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
const encoder = new TextEncoder()

type RequiredSetting =
  | 'BUILDER_PORTAL_ORIGIN'
  | 'BUILDER_SESSION_SECRET'
  | 'BUILDER_DATABASE_URL'
  | 'BUILDER_SIWS_DOMAIN'
  | 'BUILDER_SIWS_URI'
export type StartupDiagnostic =
  | DatabaseDiagnostic
  | 'startup_config'
  | 'startup_store'
  | 'startup_crypto'
  | 'startup_database'
  | `missing_${RequiredSetting}`
type Peer = { remoteAddr?: { transport?: string; hostname?: string } }

function nonEmptyExact(value: string | undefined): string | undefined {
  return value && value === value.trim() ? value : undefined
}

function parseOptionalInt(
  raw: string | undefined,
  min: number,
): number | undefined {
  if (raw === undefined || raw.trim() === '') return undefined
  const trimmed = raw.trim()
  if (!/^\d+$/.test(trimmed)) {
    throw new Error('Invalid integer setting')
  }
  const value = Number(trimmed)
  if (!Number.isSafeInteger(value) || value < min) {
    throw new Error('Invalid integer setting')
  }
  return value
}

function parseHttpsOrigin(value: string | undefined): string | undefined {
  const exact = nonEmptyExact(value)
  if (!exact) return undefined
  try {
    const parsed = new URL(exact)
    if (
      parsed.origin !== exact ||
      parsed.username ||
      parsed.password ||
      parsed.protocol !== 'https:'
    ) {
      return undefined
    }
    return exact
  } catch {
    return undefined
  }
}

function decodeBase64Url(segment: string): Uint8Array<ArrayBuffer> | null {
  if (
    !segment ||
    !BASE64URL_PATTERN.test(segment) ||
    segment.length % 4 === 1
  ) {
    return null
  }
  const normalized = segment.replaceAll('-', '+').replaceAll('_', '/')
  const padding = (4 - (normalized.length % 4)) % 4
  try {
    const binary = atob(normalized + '='.repeat(padding))
    const bytes = new Uint8Array(new ArrayBuffer(binary.length))
    for (let i = 0; i < binary.length; i += 1) {
      bytes[i] = binary.charCodeAt(i)
    }
    return bytes
  } catch {
    return null
  }
}

function parseJsonObject(bytes: Uint8Array): Record<string, unknown> | null {
  try {
    const parsed: unknown = JSON.parse(
      new TextDecoder('utf-8', { fatal: true }).decode(bytes),
    )
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
      return null
    }
    return parsed as Record<string, unknown>
  } catch {
    return null
  }
}

async function sha256Bytes(value: string): Promise<Uint8Array> {
  const digest = await crypto.subtle.digest('SHA-256', encoder.encode(value))
  return new Uint8Array(digest)
}

function constantTimeEqual(a: Uint8Array, b: Uint8Array): boolean {
  if (a.byteLength !== b.byteLength) return false
  let diff = 0
  for (let i = 0; i < a.byteLength; i += 1) {
    diff |= a[i] ^ b[i]
  }
  return diff === 0
}

async function sha256Hex(value: string): Promise<string> {
  const bytes = await sha256Bytes(value)
  return Array.from(
    bytes,
    (byte) => byte.toString(16).padStart(2, '0'),
  ).join('')
}

/** Verify an admin HS256 JWT against fixed issuer, audience, and lifetime bounds. */
export async function verifyAdminJwt(
  token: string,
  hmacKey: CryptoKey,
  nowSec = Math.floor(Date.now() / 1000),
): Promise<{ sub?: string } | null> {
  if (
    typeof token !== 'string' ||
    token.length === 0 ||
    token.length > ADMIN_JWT_MAX_BYTES
  ) {
    return null
  }
  const segments = token.split('.')
  if (segments.length !== 3) return null
  const [headerB64, payloadB64, signatureB64] = segments
  const headerBytes = decodeBase64Url(headerB64)
  const payloadBytes = decodeBase64Url(payloadB64)
  const signatureBytes = decodeBase64Url(signatureB64)
  if (
    !headerBytes ||
    !payloadBytes ||
    !signatureBytes ||
    signatureBytes.byteLength !== 32
  ) {
    return null
  }
  const header = parseJsonObject(headerBytes)
  if (
    !header ||
    header.alg !== 'HS256' ||
    (header.typ !== undefined && header.typ !== 'JWT') ||
    header.crit !== undefined
  ) {
    return null
  }
  const validSignature = await crypto.subtle.verify(
    'HMAC',
    hmacKey,
    signatureBytes,
    encoder.encode(`${headerB64}.${payloadB64}`),
  )
  if (!validSignature) return null

  const payload = parseJsonObject(payloadBytes)
  if (!payload) return null
  if (
    payload.iss !== ADMIN_JWT_ISSUER ||
    payload.aud !== ADMIN_JWT_AUDIENCE ||
    typeof payload.exp !== 'number' ||
    !Number.isFinite(payload.exp) ||
    payload.exp <= nowSec
  ) {
    return null
  }
  if (
    payload.iat !== undefined &&
    (typeof payload.iat !== 'number' ||
      !Number.isFinite(payload.iat) ||
      payload.iat > nowSec + ADMIN_JWT_CLOCK_SKEW_SEC)
  ) {
    return null
  }
  if (
    payload.nbf !== undefined &&
    (typeof payload.nbf !== 'number' ||
      !Number.isFinite(payload.nbf) ||
      payload.nbf > nowSec + ADMIN_JWT_CLOCK_SKEW_SEC)
  ) {
    return null
  }
  let sub: string | undefined
  if (payload.sub !== undefined) {
    if (typeof payload.sub !== 'string' || payload.sub.length === 0) {
      return null
    }
    sub = payload.sub
  }
  return { sub }
}

/** localTest is injection for disposable loopback tests, never an environment switch. */
export async function createBuilderRuntime(
  read: (name: string) => string | undefined,
  options: {
    localTest?: boolean
    onDiagnostic?: (code: StartupDiagnostic) => void
  } = {},
) {
  const environment = readEnvironment(read)
  const report = (code: StartupDiagnostic) => {
    try {
      if (options.onDiagnostic) options.onDiagnostic(code)
      else if (
        read('AZCADE_ENV') === 'dev' &&
        read('SUPABASE_URL') === 'https://tcqqicjicarycfwxbpks.supabase.co'
      ) console.info('azcade_builder_startup', code)
    } catch { /* A diagnostic sink must never change authentication. */ }
  }
  let stage: StartupDiagnostic = 'startup_config'
  let store: ReturnType<typeof createPostgresStore> | undefined
  let repository: ReturnType<typeof createRevisionRepository> | undefined
  let builderAuth: Awaited<ReturnType<typeof createBuilderAuth>> | undefined
  let builderOptions: BuilderHttpOptions | undefined
  let revisionOptions: RevisionHttpOptions | undefined
  let hmac: CryptoKey | undefined

  if (read('BUILDER_AUTH_ENABLED') === 'true') {
    try {
      const mode = read('AZCADE_ENV')
      if (
        !['dev', 'prod'].includes(mode ?? '') ||
        (options.localTest === true && mode !== 'dev')
      ) throw new Error('Invalid mode')
      const required = (name: RequiredSetting) => {
        const value = read(name)
        if (!value || value !== value.trim()) {
          report(`missing_${name}`)
          throw new Error('Missing configuration')
        }
        return value
      }
      const portalOrigin = required('BUILDER_PORTAL_ORIGIN')
      const portal = new URL(portalOrigin)
      if (
        portal.origin !== portalOrigin || portal.username || portal.password ||
        portal.protocol !== 'https:'
      ) throw new Error('Invalid origin')
      const secret = required('BUILDER_SESSION_SECRET')
      const connection = required('BUILDER_DATABASE_URL')
      stage = 'startup_store'
      store = createPostgresStore(connection, {
        localTest: options.localTest,
        onDiagnostic: report,
      })
      stage = 'startup_crypto'
      const auth = await createBuilderAuth({
        domain: required('BUILDER_SIWS_DOMAIN'),
        uri: required('BUILDER_SIWS_URI'),
        sessionSecret: secret,
        store,
      })
      // Prove schema, role and limiter availability without allocating a client window.
      stage = 'startup_database'
      await store.ready()
      stage = 'startup_crypto'
      hmac = await crypto.subtle.importKey(
        'raw',
        encoder.encode(secret),
        { name: 'HMAC', hash: 'SHA-256' },
        false,
        ['sign'],
      )
      builderAuth = auth
      builderOptions = {
        enabled: true,
        portalOrigin,
        auth,
        limiter: store,
      }
    } catch {
      report(stage)
      hmac = undefined
      builderAuth = undefined
      builderOptions = undefined
      revisionOptions = undefined
      await repository?.close().catch(() => {})
      repository = undefined
      await store?.close().catch(() => {})
      store = undefined
    }
  }

  const databaseUrl = nonEmptyExact(read('BUILDER_DATABASE_URL')) ??
    nonEmptyExact(read('SUPABASE_DB_URL'))

  // R2 config + signer (shared by R2 upload routes and Public Catalog)
  let r2Config: R2Config | undefined
  let r2Signer: R2Signer | undefined
  try {
    r2Config = readR2Config(read)
    r2Signer = createR2Signer(r2Config)
  } catch {
    r2Config = undefined
    r2Signer = undefined
  }

  // Shared Builder authenticator (Privy JWT M1-BE-02 + SIWS Builder Auth)
  let privyStore: PrivyIdentityStore | undefined
  let privyVerifier: PrivyTokenVerifier | undefined
  if (databaseUrl) {
    const privyAppId = read('PRIVY_APP_ID')?.trim()
    if (privyAppId) {
      try {
        const rawKey = read('PRIVY_VERIFICATION_KEY')?.trim()
        privyVerifier = createPrivyVerifier({
          appId: privyAppId,
          verificationKey: rawKey ? rawKey : undefined,
        })
        privyStore = createPrivyIdentityStore(databaseUrl, {
          localTest: options.localTest,
        })
      } catch {
        privyVerifier = undefined
        await privyStore?.close().catch(() => {})
        privyStore = undefined
      }
    }
  }

  const activePrivyVerifier = privyVerifier
  const activePrivyStore = privyStore
  const activeBuilderAuth = builderAuth
  const authenticateBuilder:
    | ((request: Request) => Promise<{ builderId: string } | null>)
    | undefined = (activePrivyVerifier && activePrivyStore) || activeBuilderAuth
      ? async (request: Request): Promise<{ builderId: string } | null> => {
        const authorization = request.headers.get('Authorization')
        const match = authorization ? BEARER_PATTERN.exec(authorization) : null
        if (!match) return null
        const token = match[1]
        if (activePrivyVerifier && activePrivyStore) {
          try {
            const claims = await activePrivyVerifier.verify(token)
            const builderId = await activePrivyStore.resolveIdentity(
              claims.sub,
            )
            return { builderId }
          } catch (error) {
            if (
              error instanceof PrivyAuthError &&
              error.code === 'SERVICE_UNAVAILABLE'
            ) {
              return null
            }
            if (activeBuilderAuth) {
              try {
                const session = await activeBuilderAuth.session(token)
                return { builderId: session.sub }
              } catch {
                return null
              }
            }
            return null
          }
        }
        if (activeBuilderAuth) {
          try {
            const session = await activeBuilderAuth.session(token)
            return { builderId: session.sub }
          } catch {
            return null
          }
        }
        return null
      }
      : undefined

  const revisionOrigin = parseHttpsOrigin(read('BUILDER_PORTAL_ORIGIN'))
  if (
    databaseUrl && revisionOrigin &&
    (activeBuilderAuth || (activePrivyVerifier && activePrivyStore))
  ) {
    try {
      repository = createRevisionRepository(databaseUrl, {
        localTest: options.localTest,
      })
      await repository.ready()
      revisionOptions = {
        enabled: true,
        portalOrigin: revisionOrigin,
        repository,
        authenticate: async (token) => {
          if (activePrivyVerifier && activePrivyStore) {
            try {
              const claims = await activePrivyVerifier.verify(token)
              const builderId = await activePrivyStore.resolveIdentity(
                claims.sub,
              )
              return {
                authMethod: 'privy',
                builderId,
                privyUserId: claims.sub,
                expiresAt: claims.exp,
              }
            } catch (error) {
              if (
                error instanceof PrivyAuthError &&
                error.code === 'SERVICE_UNAVAILABLE'
              ) throw new AuthError('UNAUTHORIZED')
            }
          }
          if (!activeBuilderAuth) throw new AuthError('UNAUTHORIZED')
          const session = await activeBuilderAuth.session(token)
          const digest = await crypto.subtle.digest(
            'SHA-256',
            encoder.encode(token),
          )
          return {
            session,
            tokenHash: [...new Uint8Array(digest)].map((b) =>
              b.toString(16).padStart(2, '0')
            ).join(''),
          }
        },
      }
    } catch {
      await repository?.close().catch(() => {})
      repository = undefined
      revisionOptions = undefined
    }
  }

  // R2 upload routes (M1-BE-01) + Privy JWT auth (M1-BE-02)
  let r2Store: ReturnType<typeof createR2Repository> | undefined
  let r2Options: R2HttpOptions | undefined
  const r2PortalOrigin = parseHttpsOrigin(read('BUILDER_PORTAL_ORIGIN'))
  if (r2Signer && databaseUrl && r2PortalOrigin && authenticateBuilder) {
    try {
      r2Store = createR2Repository(databaseUrl, {
        localTest: options.localTest,
      })
      r2Options = {
        enabled: true,
        portalOrigin: r2PortalOrigin,
        authenticate: authenticateBuilder,
        repository: r2Store,
        signer: r2Signer,
        verifyObject: createR2HeadVerifier(r2Signer),
      }
    } catch {
      await r2Store?.close().catch(() => {})
      r2Store = undefined
      r2Options = undefined
    }
  }

  // Public Catalog (M1-BE-04)
  let catalogRepo: ReturnType<typeof createCatalogRepository> | undefined
  let catalogOptions: CatalogHttpOptions | undefined
  if (databaseUrl && read('CATALOG_ENABLED') !== 'false') {
    try {
      catalogRepo = createCatalogRepository(databaseUrl, {
        localTest: options.localTest,
      })
      catalogOptions = {
        enabled: true,
        repository: catalogRepo,
        publicBaseUrl: r2Config?.publicBaseUrl ?? read('R2_PUBLIC_BASE_URL'),
        signer: r2Signer,
      }
    } catch {
      await catalogRepo?.close().catch(() => {})
      catalogRepo = undefined
      catalogOptions = undefined
    }
  }

  // Player Auth (M1-BE-03)
  let playerStore: ReturnType<typeof createPlayerPostgresStore> | undefined
  let playerAuthOptions: PlayerAuthHttpOptions = { enabled: false }
  if (read('PLAYER_AUTH_ENABLED') === 'true' && databaseUrl) {
    try {
      const domain = nonEmptyExact(read('PLAYER_SIWS_DOMAIN'))
      const uri = nonEmptyExact(read('PLAYER_SIWS_URI'))
      const sessionSecret = nonEmptyExact(read('PLAYER_SESSION_SECRET'))
      if (!domain || !uri || !sessionSecret) {
        throw new Error('Missing player auth configuration')
      }
      const heliusConfig = readHeliusSgtConfig(read)
      const verifySgt = createHeliusSgtVerifier(heliusConfig)
      playerStore = createPlayerPostgresStore(databaseUrl, {
        localTest: options.localTest,
      })
      const playerCore = await createAuth({
        domain,
        uri,
        sessionSecret,
        store: playerStore,
        verifySgt,
        requireSgt: read('PLAYER_REQUIRE_SGT') === 'true',
      })
      playerAuthOptions = {
        enabled: true,
        auth: playerCore,
        profiles: playerStore.profiles,
      }
    } catch {
      await playerStore?.close().catch(() => {})
      playerStore = undefined
      playerAuthOptions = { enabled: false }
    }
  }

  // Admin Review (M1-BE-05)
  let adminRepo: ReturnType<typeof createAdminReviewRepository> | undefined
  let adminSql: ReturnType<typeof postgres> | undefined
  let adminReviewOptions: AdminReviewHttpOptions | undefined
  if (read('ADMIN_REVIEW_ENABLED') === 'true' && databaseUrl) {
    try {
      const adminOrigin = parseHttpsOrigin(read('ADMIN_CONSOLE_ORIGIN'))
      const adminSecret = nonEmptyExact(read('ADMIN_SESSION_SECRET'))
      if (
        !adminOrigin ||
        !adminSecret ||
        encoder.encode(adminSecret).length < 32
      ) {
        throw new Error('Invalid admin review configuration')
      }
      const adminHmacKey = await crypto.subtle.importKey(
        'raw',
        encoder.encode(adminSecret),
        { name: 'HMAC', hash: 'SHA-256' },
        false,
        ['verify'],
      )
      const pgConfig = postgresConnectionConfig(databaseUrl, options.localTest)
      adminSql = postgres(pgConfig.connection, {
        ssl: pgConfig.ssl,
        max: 2,
        prepare: false,
        connect_timeout: 5,
        onnotice: () => {},
        debug: false,
      })
      adminRepo = createAdminReviewRepository(databaseUrl, {
        localTest: options.localTest,
      })
      let demoCodeHash: Uint8Array | undefined
      let demoIdentityId: string | undefined
      if (read('AZCADE_ENV') === 'dev') {
        const demoCode = nonEmptyExact(read('ADMIN_DEMO_ACCESS_CODE'))
        const rawDemoIdentityId = nonEmptyExact(read('ADMIN_DEMO_IDENTITY_ID'))
        if (
          demoCode &&
          rawDemoIdentityId &&
          DEMO_UUID_PATTERN.test(rawDemoIdentityId)
        ) {
          demoCodeHash = await sha256Bytes(demoCode)
          demoIdentityId = rawDemoIdentityId.toLowerCase()
        }
      }
      const activeAdminSql = adminSql
      const authenticateAdmin = async (
        token: string,
      ): Promise<AdminPrincipal | null> => {
        if (
          demoCodeHash &&
          demoIdentityId &&
          token.length <= ADMIN_JWT_MAX_BYTES
        ) {
          const candidateHash = await sha256Bytes(token)
          if (constantTimeEqual(candidateHash, demoCodeHash)) {
            return {
              adminId: demoIdentityId,
              roles: ['Reviewer', 'Publisher'],
            }
          }
        }
        const verified = await verifyAdminJwt(token, adminHmacKey)
        if (!verified) return null
        const tokenHash = await sha256Hex(token)
        const rows = await activeAdminSql.begin(async (tx) => {
          await tx`set local role service_role`
          return await tx.unsafe(
            'select azcade_admin.active_session($1, $2, $3) as session',
            [tokenHash, ADMIN_JWT_ISSUER, ADMIN_JWT_AUDIENCE],
          )
        })
        const rawSession = (rows[0] as Record<string, unknown> | undefined)
          ?.session
        if (rawSession === null || rawSession === undefined) return null
        const parsed: unknown = typeof rawSession === 'string'
          ? JSON.parse(rawSession)
          : rawSession
        if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
          return null
        }
        const record = parsed as Record<string, unknown>
        if (
          typeof record.id !== 'string' ||
          !UUID_PATTERN.test(record.id) ||
          (verified.sub !== undefined && verified.sub !== record.id) ||
          !Array.isArray(record.roles)
        ) {
          return null
        }
        const roles: AdminRole[] = []
        for (const role of record.roles) {
          if (role === 'Reviewer' || role === 'Publisher') {
            roles.push(role)
          }
        }
        if (roles.length === 0) return null
        return { adminId: record.id, roles }
      }
      adminReviewOptions = {
        enabled: true,
        adminOrigin,
        authenticateAdmin,
        repository: adminRepo,
      }
    } catch {
      await adminRepo?.close().catch(() => {})
      adminRepo = undefined
      await adminSql?.end({ timeout: 5 }).catch(() => {})
      adminSql = undefined
      adminReviewOptions = undefined
    }
  }

  // Checkout API (M2-BE-02)
  let checkoutRepo: ReturnType<typeof createCheckoutRepository> | undefined
  let checkoutOptions: CheckoutHttpOptions = { enabled: false }
  if (
    read('CHECKOUT_ENABLED') === 'true' &&
    databaseUrl &&
    playerAuthOptions.enabled &&
    playerAuthOptions.auth
  ) {
    try {
      const solanaRpcUrl = nonEmptyExact(read('SOLANA_DEVNET_RPC_URL')) ??
        'https://api.devnet.solana.com'
      const treasuryWallet = nonEmptyExact(read('AZCADE_TREASURY_WALLET'))
      const usdcMint = nonEmptyExact(read('USDC_MINT'))
      if (
        !treasuryWallet ||
        !isValidPublicKey(treasuryWallet) ||
        !usdcMint ||
        !isValidPublicKey(usdcMint)
      ) {
        throw new Error('Invalid checkout configuration')
      }
      const activePlayerAuth = playerAuthOptions.auth
      checkoutRepo = createCheckoutRepository(databaseUrl, {
        localTest: options.localTest,
      })
      checkoutOptions = {
        enabled: true,
        repository: checkoutRepo,
        authenticatePlayer: async (token: string) => {
          try {
            const session = await activePlayerAuth.session(token)
            return { wallet: session.wallet }
          } catch {
            return null
          }
        },
        authenticateBuilder,
        solanaRpcUrl,
        treasuryWallet,
        usdcMint,
      }
    } catch {
      await checkoutRepo?.close().catch(() => {})
      checkoutRepo = undefined
      checkoutOptions = { enabled: false }
    }
  }

  // SDK Handoff, Rounds Anti-Cheat & $AZC Ledger (M2-BE-01)
  let sdkRepo: ReturnType<typeof createSdkPostgresRepository> | undefined
  let sdkOptions: SdkHttpOptions = { enabled: false }
  if (
    read('SDK_ENABLED') === 'true' &&
    databaseUrl &&
    playerAuthOptions.enabled &&
    playerAuthOptions.auth
  ) {
    try {
      const sdkTokenSecret = nonEmptyExact(read('SDK_TOKEN_SECRET'))
      if (!sdkTokenSecret || encoder.encode(sdkTokenSecret).byteLength < 32) {
        throw new Error('Invalid SDK token secret')
      }
      const defaultMinDurationMs = parseOptionalInt(
        read('SDK_MIN_ROUND_DURATION_MS'),
        0,
      )
      const defaultAzcPerRound = parseOptionalInt(
        read('SDK_ROUND_AZC_REWARD'),
        0,
      )
      const defaultDailyCap = parseOptionalInt(read('SDK_DAILY_AZC_CAP'), 0)
      const defaultMaxRoundsPerHour = parseOptionalInt(
        read('SDK_MAX_ROUNDS_PER_HOUR'),
        1,
      )
      const activePlayerAuth = playerAuthOptions.auth
      sdkRepo = createSdkPostgresRepository(databaseUrl, {
        localTest: options.localTest,
        defaultMinDurationMs,
        defaultAzcPerRound,
        defaultDailyCap,
        defaultMaxRoundsPerHour,
      })
      const activeSdkRepo = sdkRepo
      playerAuthOptions.getAzcSummary = (sgtMint) =>
        activeSdkRepo.getPlayerAzcSummary(sgtMint)
      sdkOptions = {
        enabled: true,
        repository: sdkRepo,
        sdkTokenSecret,
        nativeLoginEnabled: read('SDK_NATIVE_LOGIN_ENABLED') === 'true',
        verifyPlayerToken: async (token: string) => {
          const session = await activePlayerAuth.session(token)
          return { wallet: session.wallet, sgtMint: session.sgtMint }
        },
      }
    } catch {
      await sdkRepo?.close().catch(() => {})
      sdkRepo = undefined
      sdkOptions = { enabled: false }
    }
  }

  let releaseRepo: ReturnType<typeof createReleaseRepository> | undefined
  let releaseOptions: ReleaseHttpOptions = { enabled: false }
  if (read('LOBBY_RELEASES_ENABLED') === 'true' && databaseUrl) {
    try {
      releaseRepo = createReleaseRepository(databaseUrl, {
        localTest: options.localTest,
      })
      releaseOptions = { enabled: true, repository: releaseRepo }
    } catch {
      await releaseRepo?.close().catch(() => {})
      releaseRepo = undefined
    }
  }

  let detailsRepo: ReturnType<typeof createDetailsRepository> | undefined
  let detailsOptions: DetailsHttpOptions = { enabled: false }
  if (read('LOBBY_DETAILS_ENABLED') === 'true' && databaseUrl) {
    try {
      detailsRepo = createDetailsRepository(databaseUrl, {
        localTest: options.localTest,
      })
      detailsOptions = { enabled: true, repository: detailsRepo }
    } catch {
      await detailsRepo?.close().catch(() => {})
      detailsRepo = undefined
    }
  }
  let discoveryRepo: ReturnType<typeof createDiscoveryRepository> | undefined
  let discoveryOptions: DiscoveryHttpOptions = { enabled: false }
  if (read('LOBBY_DISCOVERY_ENABLED') === 'true' && databaseUrl) {
    try {
      discoveryRepo = createDiscoveryRepository(databaseUrl, {
        localTest: options.localTest,
      })
      discoveryOptions = { enabled: true, repository: discoveryRepo }
    } catch {
      await discoveryRepo?.close().catch(() => {})
      discoveryRepo = undefined
    }
  }
  const app = createApp(
    environment,
    builderOptions,
    revisionOptions,
    undefined,
    r2Options,
    catalogOptions,
    playerAuthOptions,
    adminReviewOptions,
    checkoutOptions,
    sdkOptions,
    releaseOptions,
    detailsOptions,
    discoveryOptions,
  )

  return {
    async fetch(request: Request, info?: Peer): Promise<Response> {
      let trustedBuilderClientKey: string | undefined
      const peer = info?.remoteAddr
      if (
        hmac && peer?.transport === 'tcp' &&
        typeof peer.hostname === 'string' &&
        peer.hostname.length <= 64 && /^[0-9a-fA-F:.]+$/.test(peer.hostname)
      ) {
        const bytes = await crypto.subtle.sign(
          'HMAC',
          hmac,
          encoder.encode(
            'azcade-builder-auth-limit:v1:' + peer.hostname,
          ),
        )
        trustedBuilderClientKey = Array.from(
          new Uint8Array(bytes),
          (value) => value.toString(16).padStart(2, '0'),
        ).join('')
      }
      return await app.fetch(request, { trustedBuilderClientKey })
    },
    async close() {
      await Promise.allSettled([
        repository?.close(),
        store?.close(),
        r2Store?.close(),
        privyStore?.close(),
        catalogRepo?.close(),
        playerStore?.close(),
        adminRepo?.close(),
        adminSql?.end({ timeout: 5 }),
        checkoutRepo?.close(),
        sdkRepo?.close(),
        releaseRepo?.close(),
        detailsRepo?.close(),
        discoveryRepo?.close(),
      ])
    },
  }
}
