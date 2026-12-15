import { createApp, readEnvironment } from '../../app.ts'
import { createBuilderAuth } from './core.ts'
import { createPostgresStore } from './postgres.ts'

type Peer = { remoteAddr?: { transport?: string; hostname?: string } }
/** localTest is injection for disposable loopback tests, never an environment switch. */
export async function createBuilderRuntime(
  read: (name: string) => string | undefined,
  options: { localTest?: boolean } = {},
) {
  const environment = readEnvironment(read)
  let store: ReturnType<typeof createPostgresStore> | undefined
  let app = createApp(environment)
  let hmac: CryptoKey | undefined
  if (read('BUILDER_AUTH_ENABLED') === 'true') {
    try {
      const mode = read('AZCADE_ENV')
      if (
        !['dev', 'prod'].includes(mode ?? '') ||
        (options.localTest === true && mode !== 'dev')
      ) throw new Error('Invalid mode')
      const required = (name: string) => {
        const value = read(name)
        if (!value || value !== value.trim()) {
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
      store = createPostgresStore(required('BUILDER_DATABASE_URL'), options)
      const auth = await createBuilderAuth({
        domain: required('BUILDER_SIWS_DOMAIN'),
        uri: required('BUILDER_SIWS_URI'),
        sessionSecret: secret,
        store,
      })
      // Prove schema, role and limiter availability without allocating a client window.
      await store.ready()
      hmac = await crypto.subtle.importKey(
        'raw',
        new TextEncoder().encode(secret),
        { name: 'HMAC', hash: 'SHA-256' },
        false,
        ['sign'],
      )
      app = createApp(environment, {
        enabled: true,
        portalOrigin,
        auth,
        limiter: store,
      })
    } catch {
      hmac = undefined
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
      await store?.close()
    },
  }
}
