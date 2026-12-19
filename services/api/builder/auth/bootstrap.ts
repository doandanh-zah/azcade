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
import { createBuilderAuth } from './core.ts'
import {
  createPostgresStore,
  type DatabaseDiagnostic,
  postgresConnectionConfig,
} from './postgres.ts'
import type { BuilderHttpOptions } from './routes.ts'

const ADMIN_JWT_ISSUER = 'https://azcade.zahdoan.space/admin'
const ADMIN_JWT_AUDIENCE = 'azcade-admin'
const ADMIN_JWT_MAX_BYTES = 8192
const ADMIN_JWT_CLOCK_SKEW_SEC = 30
const BEARER_PATTERN = /^Bearer ([^\s]+)$/
const BASE64URL_PATTERN = /^[A-Za-z0-9_-]+$/
const UUID_PATTERN =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/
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

async function sha256Hex(value: string): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', encoder.encode(value))
  return Array.from(
    new Uint8Array(digest),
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
      repository = createRevisionRepository(connection, {
        localTest: options.localTest,
      })
      try {
        await repository.ready()
      } catch {
        await repository.close().catch(() => {})
        repository = undefined
      }
      builderAuth = auth
      builderOptions = {
        enabled: true,
        portalOrigin,
        auth,
        limiter: store,
      }
      revisionOptions = repository
        ? { enabled: true, portalOrigin, auth, repository }
        : undefined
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

  // R2 upload routes (M1-BE-01) + Privy JWT auth (M1-BE-02)
  let r2Store: ReturnType<typeof createR2Repository> | undefined
  let privyStore: PrivyIdentityStore | undefined
  let r2Options: R2HttpOptions | undefined
  const r2PortalOrigin = parseHttpsOrigin(read('BUILDER_PORTAL_ORIGIN'))
  if (r2Signer && databaseUrl && r2PortalOrigin) {
    let privyVerifier: PrivyTokenVerifier | undefined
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

    const activePrivyVerifier = privyVerifier
    const activePrivyStore = privyStore
    const activeBuilderAuth = builderAuth
    if ((activePrivyVerifier && activePrivyStore) || activeBuilderAuth) {
      try {
        r2Store = createR2Repository(databaseUrl, {
          localTest: options.localTest,
        })
        const authenticate = async (
          request: Request,
        ): Promise<{ builderId: string } | null> => {
          const authorization = request.headers.get('Authorization')
          const match = authorization
            ? BEARER_PATTERN.exec(authorization)
            : null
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
        r2Options = {
          enabled: true,
          portalOrigin: r2PortalOrigin,
          authenticate,
          repository: r2Store,
          signer: r2Signer,
          verifyObject: createR2HeadVerifier(r2Signer),
        }
      } catch {
        await r2Store?.close().catch(() => {})
        r2Store = undefined
        await privyStore?.close().catch(() => {})
        privyStore = undefined
        r2Options = undefined
      }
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
      const activeAdminSql = adminSql
      const authenticateAdmin = async (
        token: string,
      ): Promise<AdminPrincipal | null> => {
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

  const app = createApp(
    environment,
    builderOptions,
    revisionOptions,
    undefined,
    r2Options,
    catalogOptions,
    playerAuthOptions,
    adminReviewOptions,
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
      ])
    },
  }
}
