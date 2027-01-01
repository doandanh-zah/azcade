import {
  type AdminReviewHttpOptions,
  installAdminReviewRoutes,
} from './admin/review/routes.ts'
import {
  installPlayerAuthRoutes,
  type PlayerAuthHttpOptions,
} from './auth/routes.ts'
import {
  type ArtifactHttpOptions,
  installArtifactRoutes,
} from './builder/artifacts/routes.ts'
import { installR2Routes, type R2HttpOptions } from './builder/r2/routes.ts'
import {
  installRevisionRoutes,
  type RevisionHttpOptions,
} from './builder/revisions/routes.ts'
import {
  type CatalogHttpOptions,
  installCatalogRoutes,
} from './catalog/routes.ts'
import {
  installReleaseRoutes,
  type ReleaseHttpOptions,
} from './catalog/releases.ts'
import {
  type DetailsHttpOptions,
  installDetailsRoutes,
} from './catalog/details.ts'
import {
  type DiscoveryHttpOptions,
  installDiscoveryRoutes,
} from './catalog/discovery.ts'
import {
  type CheckoutHttpOptions,
  installCheckoutRoutes,
} from './checkout/routes.ts'
import { installSdkRoutes, type SdkHttpOptions } from './sdk/routes.ts'
import { Hono } from 'hono'
import {
  type BuilderHttpOptions,
  type BuilderRuntime,
  installBuilderRoutes,
} from './builder/auth/routes.ts'

export interface ApiEnvironment {
  cluster: 'devnet'
  programId: string | null
}

export function readEnvironment(
  read: (name: string) => string | undefined,
): ApiEnvironment {
  if (read('SOLANA_CLUSTER') !== 'devnet') {
    throw new Error('SOLANA_CLUSTER must be devnet')
  }
  const programId = read('AZCADE_PROGRAM_ID')?.trim() || null
  if (programId !== null && !isPublicKey(programId)) {
    throw new Error('AZCADE_PROGRAM_ID must be a Solana public key')
  }
  return { cluster: 'devnet', programId }
}

function isPublicKey(value: string): boolean {
  const alphabet = '123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz'
  if (value.length < 32 || value.length > 44) return false
  let decoded = 0n
  for (const character of value) {
    const digit = alphabet.indexOf(character)
    if (digit === -1) return false
    decoded = decoded * 58n + BigInt(digit)
  }
  let bytes = 0
  while (decoded > 0n) {
    decoded >>= 8n
    bytes += 1
  }
  return bytes + (value.match(/^1*/)?.[0].length ?? 0) === 32
}

export function createApp(
  environment: ApiEnvironment,
  builder?: BuilderHttpOptions,
  revisions?: RevisionHttpOptions,
  artifacts?: ArtifactHttpOptions,
  r2?: R2HttpOptions,
  catalog?: CatalogHttpOptions,
  playerAuth?: PlayerAuthHttpOptions,
  adminReview?: AdminReviewHttpOptions,
  checkout?: CheckoutHttpOptions,
  sdk?: SdkHttpOptions,
  releases?: ReleaseHttpOptions,
  details?: DetailsHttpOptions,
  discovery?: DiscoveryHttpOptions,
) {
  const app = new Hono<BuilderRuntime>().basePath('/api')
  installBuilderRoutes(app, builder)
  installArtifactRoutes(app, artifacts)
  installRevisionRoutes(app, revisions)
  installR2Routes(app, r2)
  installReleaseRoutes(app, releases)
  installDetailsRoutes(app, details)
  installDiscoveryRoutes(app, discovery)
  installCatalogRoutes(app, catalog)
  if (playerAuth) installPlayerAuthRoutes(app, playerAuth)
  installAdminReviewRoutes(app, adminReview)
  installCheckoutRoutes(app, checkout)
  installSdkRoutes(app, sdk)
  app.get(
    '/v1/health',
    (context) => context.json({ ok: true, ...environment }),
  )
  app.notFound((context) =>
    context.json(
      { error: { code: 'NOT_FOUND', message: 'Unknown route' } },
      404,
    )
  )
  app.onError((_error, context) =>
    context.json(
      { error: { code: 'INTERNAL', message: 'Unexpected error' } },
      500,
    )
  )
  return app
}
