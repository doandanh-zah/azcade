import { createRevisionRepository } from '../revisions/postgres.ts'
import { createApp, readEnvironment } from '../../app.ts'
import { createBuilderAuth } from './core.ts'
import { createPostgresStore, type DatabaseDiagnostic } from './postgres.ts'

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
  let app = createApp(environment)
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
        new TextEncoder().encode(secret),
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
      app = createApp(
        environment,
        {
          enabled: true,
          portalOrigin,
          auth,
          limiter: store,
        },
        repository
          ? { enabled: true, portalOrigin, auth, repository }
          : undefined,
      )
    } catch {
      report(stage)
      hmac = undefined
      await repository?.close().catch(() => {})
      repository = undefined
      await store?.close().catch(() => {})
      store = undefined
      app = createApp(environment)
    }
  }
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
          new TextEncoder().encode(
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
      await repository?.close()
      await store?.close()
    },
  }
}
