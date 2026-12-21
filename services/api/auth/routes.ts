import type { Context, Hono } from 'hono'
import type { PlayerAzcSummary } from '../sdk/postgres.ts'
import type { BuilderRuntime } from '../builder/auth/routes.ts'
import { AuthError, type createAuth } from './core.ts'
import {
  PlayerBindingConflictError,
  type PlayerProfileStore,
} from './postgres.ts'

export interface PlayerAuthHttpOptions {
  enabled: boolean
  auth?: Awaited<ReturnType<typeof createAuth>>
  profiles?: PlayerProfileStore
  getAzcSummary?: (sgtMint: string | null) => Promise<PlayerAzcSummary>
}

type ActivePlayerAuthOptions = {
  enabled: true
  auth: Awaited<ReturnType<typeof createAuth>>
  profiles: PlayerProfileStore
  getAzcSummary?: (sgtMint: string | null) => Promise<PlayerAzcSummary>
}

type ErrorStatus = 400 | 401 | 403 | 409 | 500 | 503

const MAX_BODY_BYTES = 8192

function configured(
  options?: PlayerAuthHttpOptions,
): options is ActivePlayerAuthOptions {
  return options?.enabled === true &&
    typeof options.auth?.challenge === 'function' &&
    typeof options.auth?.verify === 'function' &&
    typeof options.auth?.session === 'function' &&
    typeof options.profiles?.upsert === 'function' &&
    typeof options.profiles?.get === 'function' &&
    typeof options.profiles?.getByWallet === 'function'
}

function failure(
  c: Context<BuilderRuntime>,
  code: string,
  message: string,
  status: ErrorStatus,
) {
  return c.json({ error: { code, message } }, status)
}

async function readJsonFields(
  request: Request,
  fields: string[],
): Promise<Record<string, string>> {
  const reader = request.body?.getReader()
  const chunks: Uint8Array[] = []
  let bytes = 0
  if (reader) {
    try {
      while (true) {
        const chunk = await reader.read()
        if (chunk.done) break
        bytes += chunk.value.byteLength
        if (bytes > MAX_BODY_BYTES) {
          await reader.cancel()
          throw new Error('body')
        }
        chunks.push(chunk.value)
      }
    } finally {
      reader.releaseLock()
    }
  }
  const contentType = request.headers.get('content-type')?.split(';')[0]
    .trim().toLowerCase()
  if (contentType !== 'application/json') throw new Error('body')
  const data = new Uint8Array(bytes)
  let offset = 0
  for (const chunk of chunks) {
    data.set(chunk, offset)
    offset += chunk.byteLength
  }
  const value: unknown = JSON.parse(
    new TextDecoder('utf-8', { fatal: true }).decode(data),
  )
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    throw new Error('body')
  }
  const record = value as Record<string, unknown>
  if (
    Object.keys(record).length !== fields.length ||
    fields.some((key) => typeof record[key] !== 'string' || !record[key])
  ) {
    throw new Error('body')
  }
  return record as Record<string, string>
}

export function installPlayerAuthRoutes(
  app: Hono<BuilderRuntime>,
  options?: PlayerAuthHttpOptions,
) {
  app.post('/v1/auth/challenge', async (c) => {
    c.header('Cache-Control', 'no-store')
    if (!configured(options)) {
      return failure(
        c,
        'SERVICE_UNAVAILABLE',
        'Player auth is not active',
        503,
      )
    }
    let input: Record<string, string>
    try {
      input = await readJsonFields(c.req.raw, ['wallet'])
    } catch {
      return failure(c, 'BAD_REQUEST', 'Invalid request body', 400)
    }
    try {
      const challenge = await options.auth.challenge(input.wallet)
      return c.json(challenge, 200)
    } catch (error) {
      if (error instanceof AuthError && error.code === 'UNAUTHORIZED') {
        return failure(c, 'BAD_REQUEST', 'Invalid wallet public key', 400)
      }
      return failure(c, 'INTERNAL', 'Unexpected error', 500)
    }
  })

  app.post('/v1/auth/verify', async (c) => {
    c.header('Cache-Control', 'no-store')
    if (!configured(options)) {
      return failure(
        c,
        'SERVICE_UNAVAILABLE',
        'Player auth is not active',
        503,
      )
    }
    let input: Record<string, string>
    try {
      input = await readJsonFields(c.req.raw, [
        'wallet',
        'message',
        'signature',
      ])
    } catch {
      return failure(c, 'BAD_REQUEST', 'Invalid request body', 400)
    }
    try {
      const { token, session } = await options.auth.verify({
        wallet: input.wallet,
        message: input.message,
        signature: input.signature,
      })
      await options.profiles.upsert(session.sgtMint, session.wallet)
      return c.json(
        {
          token,
          player: {
            sgtMint: session.sgtMint,
            wallet: session.wallet,
            seekerVerified: session.sgtMint !== null,
            hasPlayerAccount: false,
          },
        },
        200,
      )
    } catch (error) {
      if (error instanceof PlayerBindingConflictError) {
        return failure(
          c,
          'WALLET_BINDING_CONFLICT',
          'Wallet or Seeker Genesis Token is already bound to another account',
          409,
        )
      }
      if (error instanceof AuthError) {
        if (error.code === 'UNAUTHORIZED') {
          return failure(c, 'UNAUTHORIZED', 'Unauthorized', 401)
        }
        if (error.code === 'NO_SGT') {
          return failure(c, 'NO_SGT', 'Seeker Genesis Token required', 403)
        }
      }
      return failure(c, 'INTERNAL', 'Unexpected error', 500)
    }
  })

  app.get('/v1/me', async (c) => {
    c.header('Cache-Control', 'no-store')
    if (!configured(options)) {
      return failure(
        c,
        'SERVICE_UNAVAILABLE',
        'Player auth is not active',
        503,
      )
    }
    const authorization = c.req.header('Authorization')
    if (!authorization || !/^Bearer [^\s]+$/.test(authorization)) {
      return failure(c, 'UNAUTHORIZED', 'Unauthorized', 401)
    }
    try {
      const session = await options.auth.session(authorization.slice(7))
      const profile = await options.profiles.getByWallet(session.wallet)
      if (!profile) {
        return failure(c, 'UNAUTHORIZED', 'Unauthorized', 401)
      }
      if (
        profile.wallet !== session.wallet ||
        (session.sgtMint !== null && profile.sgtMint !== null &&
          profile.sgtMint !== session.sgtMint)
      ) {
        return failure(
          c,
          'WALLET_BINDING_CONFLICT',
          'Wallet or Seeker Genesis Token binding mismatch',
          409,
        )
      }
      return c.json(
        {
          sgtMint: session.sgtMint,
          wallet: session.wallet,
          seekerVerified: session.sgtMint !== null,
          displayName: profile.displayName,
          azc: options.getAzcSummary
            ? await options.getAzcSummary(session.sgtMint)
            : { balance: 0, earnedToday: 0, dailyCap: null },
          rank: null,
          pixelsSprayed: 0,
          hasSeasonPass: false,
        },
        200,
      )
    } catch (error) {
      if (error instanceof AuthError && error.code === 'UNAUTHORIZED') {
        return failure(c, 'UNAUTHORIZED', 'Unauthorized', 401)
      }
      return failure(c, 'INTERNAL', 'Unexpected error', 500)
    }
  })
}
