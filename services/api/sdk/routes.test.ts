import { Hono } from 'hono'
import type { BuilderRuntime } from '../builder/auth/routes.ts'
import {
  type CreateHandoffInput,
  type HandoffRecord,
  type PlayerAzcSummary,
  type SdkGameInfo,
  type SdkRepository,
  SdkRepositoryError,
  type StartedRound,
  type StartRoundInput,
  type SubmitRoundInput,
  type SubmittedRoundResult,
} from './postgres.ts'
import {
  installSdkRoutes,
  issueSdkToken,
  type SdkHttpOptions,
  type VerifiedPlayerIdentity,
  verifySdkToken,
} from './routes.ts'

const SDK_SECRET = 'synthetic-sdk-token-secret-32-bytes-minimum!'
const GAME_1: SdkGameInfo = {
  id: '20000000-0000-4000-8000-000000000372',
  slug: 'synthetic-runner',
  minDurationMs: 5_000,
  azcPerRound: 30,
  dailyCap: 50,
  maxRoundsPerHour: 2,
}
const GAME_2: SdkGameInfo = {
  id: '20000000-0000-4000-8000-000000000373',
  slug: 'other-game',
  minDurationMs: 5_000,
  azcPerRound: 10,
  dailyCap: 500,
  maxRoundsPerHour: 30,
}

const SGT_PLAYER: VerifiedPlayerIdentity = {
  wallet: '1'.repeat(32),
  sgtMint: 'A'.repeat(32),
}
const NON_SGT_PLAYER: VerifiedPlayerIdentity = {
  wallet: '2'.repeat(32),
  sgtMint: null,
}

function assert(
  condition: boolean,
  message = 'assertion failed',
): asserts condition {
  if (!condition) throw new Error(message)
}

interface StoredRound {
  id: string
  gameId: string
  wallet: string
  sgtMint: string | null
  nonce: string
  startedAtMs: number
  expiresAtMs: number
  submittedAtMs: number | null
  status: 'open' | 'confirmed' | 'rejected' | 'capReached'
  outcome: string | null
  score: number | null
  durationMs: number | null
  evidenceJson: string | null
  azcRequested: number
  azcAwarded: number
}

function createMemorySdkRepository(clock: () => number): SdkRepository & {
  ledgerEntries: Array<{ sgtMint: string; roundId: string; amount: number }>
} {
  const games = [GAME_1, GAME_2]
  const gameKeys: Record<string, SdkGameInfo> = {
    'game-key-1': GAME_1,
    'game-key-2': GAME_2,
  }
  const handoffs = new Map<string, HandoffRecord>()
  const rounds = new Map<string, StoredRound>()
  const ledgerEntries: Array<
    { sgtMint: string; roundId: string; amount: number }
  > = []
  const dailyTotals = new Map<string, number>()

  function utcDayKey(sgtMint: string): string {
    const day = new Date(clock()).toISOString().slice(0, 10)
    return `${sgtMint}:${day}`
  }

  function balanceFor(sgtMint: string): number {
    return ledgerEntries
      .filter((entry) => entry.sgtMint === sgtMint)
      .reduce((sum, entry) => sum + entry.amount, 0)
  }

  return {
    ledgerEntries,

    resolveGameByIdOrSlug(
      input: { gameId?: string; gameSlug?: string },
    ): Promise<SdkGameInfo | null> {
      const found = games.find((g) =>
        (input.gameId && g.id === input.gameId) ||
        (input.gameSlug && g.slug === input.gameSlug)
      ) ?? null
      return Promise.resolve(found ? { ...found } : null)
    },

    resolveGameByKey(gameKey: string): Promise<SdkGameInfo | null> {
      const found = gameKeys[gameKey] ?? null
      return Promise.resolve(found ? { ...found } : null)
    },

    createHandoff(input: CreateHandoffInput): Promise<HandoffRecord> {
      const nowMs = clock()
      const record: HandoffRecord = {
        code: input.code,
        purpose: input.purpose,
        gameId: input.gameId,
        wallet: input.wallet,
        sgtMint: input.sgtMint,
        registrationVersion: input.registrationVersion,
        payload: structuredClone(input.payload),
        createdAt: new Date(nowMs).toISOString(),
        expiresAt: new Date(nowMs + input.ttlSeconds * 1000).toISOString(),
        consumedAt: null,
      }
      handoffs.set(record.code, record)
      return Promise.resolve(structuredClone(record))
    },

    exchangeHandoff(
      code: string,
      gameId: string,
    ): Promise<HandoffRecord | null> {
      const record = handoffs.get(code)
      const nowMs = clock()
      if (
        !record ||
        record.gameId !== gameId ||
        record.consumedAt !== null ||
        Date.parse(record.expiresAt) <= nowMs
      ) {
        return Promise.resolve(null)
      }
      record.consumedAt = new Date(nowMs).toISOString()
      return Promise.resolve(structuredClone(record))
    },

    startRound(input: StartRoundInput): Promise<StartedRound> {
      const nowMs = clock()
      const recent =
        Array.from(rounds.values()).filter((r) =>
          r.gameId === input.gameId &&
          r.wallet === input.wallet &&
          r.startedAtMs > nowMs - 3_600_000
        ).length
      if (recent >= input.maxPerHour) {
        return Promise.reject(
          new SdkRepositoryError('RATE_LIMITED', 'Too many rounds started'),
        )
      }
      const id = crypto.randomUUID()
      const stored: StoredRound = {
        id,
        gameId: input.gameId,
        wallet: input.wallet,
        sgtMint: input.sgtMint,
        nonce: input.nonce,
        startedAtMs: nowMs,
        expiresAtMs: nowMs + 3_600_000,
        submittedAtMs: null,
        status: 'open',
        outcome: null,
        score: null,
        durationMs: null,
        evidenceJson: null,
        azcRequested: 0,
        azcAwarded: 0,
      }
      rounds.set(id, stored)
      return Promise.resolve({
        roundId: id,
        gameId: stored.gameId,
        startedAt: new Date(stored.startedAtMs).toISOString(),
        expiresAt: new Date(stored.expiresAtMs).toISOString(),
        nonce: stored.nonce,
      })
    },

    submitRound(input: SubmitRoundInput): Promise<SubmittedRoundResult> {
      const round = rounds.get(input.roundId)
      if (
        !round ||
        round.gameId !== input.gameId ||
        round.wallet !== input.wallet ||
        round.nonce !== input.nonce
      ) {
        return Promise.reject(
          new SdkRepositoryError('ROUND_NOT_FOUND', 'Round not found'),
        )
      }

      const nowMs = clock()
      const evidenceJson =
        input.evidence === null || input.evidence === undefined
          ? null
          : JSON.stringify(input.evidence)
      const seekerVerified = round.sgtMint !== null

      if (round.submittedAtMs !== null) {
        if (
          round.outcome !== input.outcome ||
          round.score !== input.score ||
          round.durationMs !== input.durationMs ||
          round.evidenceJson !== evidenceJson
        ) {
          return Promise.reject(
            new SdkRepositoryError('CONFLICT', 'Conflicting round replay'),
          )
        }
        const earnedToday = round.sgtMint
          ? (dailyTotals.get(utcDayKey(round.sgtMint)) ?? 0)
          : 0
        const balance = round.sgtMint ? balanceFor(round.sgtMint) : 0
        const capReached = seekerVerified &&
          round.status !== 'rejected' &&
          (round.status === 'capReached' || earnedToday >= input.dailyCap)
        return Promise.resolve({
          status: round.status as 'confirmed' | 'rejected' | 'capReached',
          roundId: round.id,
          azcRequested: round.azcRequested,
          azcAwarded: round.azcAwarded,
          capReached,
          balance,
          earnedToday,
          dailyCap: input.dailyCap,
          seekerVerified,
        })
      }

      const elapsedMs = nowMs - round.startedAtMs
      if (
        round.expiresAtMs <= nowMs ||
        input.durationMs < input.minDurationMs ||
        elapsedMs < input.minDurationMs
      ) {
        round.submittedAtMs = nowMs
        round.status = 'rejected'
        round.outcome = input.outcome
        round.score = input.score
        round.durationMs = input.durationMs
        round.evidenceJson = evidenceJson
        round.azcRequested = seekerVerified ? input.azcReward : 0
        round.azcAwarded = 0
        return Promise.resolve({
          status: 'rejected',
          roundId: round.id,
          azcRequested: round.azcRequested,
          azcAwarded: 0,
          capReached: false,
          balance: round.sgtMint ? balanceFor(round.sgtMint) : 0,
          earnedToday: round.sgtMint
            ? (dailyTotals.get(utcDayKey(round.sgtMint)) ?? 0)
            : 0,
          dailyCap: input.dailyCap,
          seekerVerified,
        })
      }

      if (!seekerVerified || round.sgtMint === null) {
        round.submittedAtMs = nowMs
        round.status = 'confirmed'
        round.outcome = input.outcome
        round.score = input.score
        round.durationMs = input.durationMs
        round.evidenceJson = evidenceJson
        round.azcRequested = 0
        round.azcAwarded = 0
        return Promise.resolve({
          status: 'confirmed',
          roundId: round.id,
          azcRequested: 0,
          azcAwarded: 0,
          capReached: false,
          balance: 0,
          earnedToday: 0,
          dailyCap: input.dailyCap,
          seekerVerified: false,
        })
      }

      const key = utcDayKey(round.sgtMint)
      let earnedToday = dailyTotals.get(key) ?? 0
      const awarded = Math.min(
        input.azcReward,
        Math.max(0, input.dailyCap - earnedToday),
      )
      const status = awarded === 0 && input.azcReward > 0
        ? 'capReached'
        : 'confirmed'

      round.submittedAtMs = nowMs
      round.status = status
      round.outcome = input.outcome
      round.score = input.score
      round.durationMs = input.durationMs
      round.evidenceJson = evidenceJson
      round.azcRequested = input.azcReward
      round.azcAwarded = awarded

      if (awarded > 0) {
        earnedToday += awarded
        dailyTotals.set(key, earnedToday)
        ledgerEntries.push({
          sgtMint: round.sgtMint,
          roundId: round.id,
          amount: awarded,
        })
      }

      return Promise.resolve({
        status,
        roundId: round.id,
        azcRequested: input.azcReward,
        azcAwarded: awarded,
        capReached: status === 'capReached' || earnedToday >= input.dailyCap,
        balance: balanceFor(round.sgtMint),
        earnedToday,
        dailyCap: input.dailyCap,
        seekerVerified: true,
      })
    },

    getPlayerAzcSummary(
      sgtMint: string | null,
      dailyCap = 500,
    ): Promise<PlayerAzcSummary> {
      if (!sgtMint) {
        return Promise.resolve({ balance: 0, earnedToday: 0, dailyCap })
      }
      return Promise.resolve({
        balance: balanceFor(sgtMint),
        earnedToday: dailyTotals.get(utcDayKey(sgtMint)) ?? 0,
        dailyCap,
      })
    },
  }
}

function createSdkApp(options?: SdkHttpOptions) {
  const app = new Hono<BuilderRuntime>().basePath('/api')
  installSdkRoutes(app, options)
  return app
}

function makeTestHarness(
  initialNowMs = Date.parse('2026-12-21T12:00:00.000Z'),
) {
  let nowMs = initialNowMs
  const repo = createMemorySdkRepository(() => nowMs)
  const app = createSdkApp({
    enabled: true,
    repository: repo,
    sdkTokenSecret: SDK_SECRET,
    now: () => nowMs,
    verifyPlayerToken(token: string) {
      if (token === 'player-sgt-token') return Promise.resolve(SGT_PLAYER)
      if (token === 'player-nosgt-token') {
        return Promise.resolve(NON_SGT_PLAYER)
      }
      return Promise.reject(new Error('invalid token'))
    },
  })
  return {
    app,
    repo,
    advanceMs(delta: number) {
      nowMs += delta
    },
  }
}

Deno.test('SDK routes fail closed with 503 SDK_NOT_CONFIGURED when disabled', async () => {
  const app = createSdkApp({ enabled: false })
  for (
    const path of [
      '/api/v1/handoff/create',
      '/api/v1/handoff/exchange',
      '/api/v1/sdk/rounds/start',
      '/api/v1/sdk/rounds/submit',
    ]
  ) {
    const res = await app.request(path, { method: 'POST' })
    assert(res.status === 503, `expected 503 for ${path}, got ${res.status}`)
    const body = await res.json()
    assert(body.error.code === 'SDK_NOT_CONFIGURED')
  }
})

Deno.test('handoff create and single-use exchange issue game-bound sdkToken', async () => {
  const { app, advanceMs } = makeTestHarness()

  // Unauthenticated create -> 401
  const unauth = await app.request('/api/v1/handoff/create', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ gameSlug: GAME_1.slug, purpose: 'auth' }),
  })
  assert(unauth.status === 401)

  // Authenticated create -> 201
  const createdRes = await app.request('/api/v1/handoff/create', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: 'Bearer player-sgt-token',
    },
    body: JSON.stringify({
      gameSlug: GAME_1.slug,
      purpose: 'auth',
      payload: { source: 'lobby' },
    }),
  })
  assert(createdRes.status === 201, `expected 201, got ${createdRes.status}`)
  const created = await createdRes.json()
  assert(/^[0-9a-f]{64}$/.test(created.code))
  assert(created.deepLinkUri.includes(created.code))
  assert(created.deepLinkUri.includes(GAME_1.slug))
  assert(typeof created.expiresAt === 'string')

  // Wrong game key cannot consume the handoff -> 401
  const wrongGame = await app.request('/api/v1/handoff/exchange', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'X-Game-Key': 'game-key-2',
    },
    body: JSON.stringify({ code: created.code }),
  })
  assert(wrongGame.status === 401)

  // Correct game key exchanges once -> 200 + sdkToken
  const exchangedRes = await app.request('/api/v1/handoff/exchange', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'X-Game-Key': 'game-key-1',
    },
    body: JSON.stringify({ code: created.code }),
  })
  assert(exchangedRes.status === 200)
  const exchanged = await exchangedRes.json()
  assert(exchanged.purpose === 'auth')
  assert(exchanged.wallet === SGT_PLAYER.wallet)
  assert(exchanged.sgtMint === SGT_PLAYER.sgtMint)
  assert(exchanged.seekerVerified === true)
  assert(exchanged.payload.source === 'lobby')
  assert(
    typeof exchanged.sdkToken === 'string' && exchanged.sdkToken.length > 20,
  )

  // Replay exchange -> 401
  const replayRes = await app.request('/api/v1/handoff/exchange', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'X-Game-Key': 'game-key-1',
    },
    body: JSON.stringify({ code: created.code }),
  })
  assert(replayRes.status === 401)

  // Cross-game sdkToken rejected with 403
  const crossGameStart = await app.request('/api/v1/sdk/rounds/start', {
    method: 'POST',
    headers: {
      'X-Game-Key': 'game-key-2',
      Authorization: `Bearer ${exchanged.sdkToken}`,
    },
  })
  assert(crossGameStart.status === 403)

  // Expired handoff cannot be exchanged
  const expiringRes = await app.request('/api/v1/handoff/create', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: 'Bearer player-sgt-token',
    },
    body: JSON.stringify({ gameId: GAME_1.id, purpose: 'checkout' }),
  })
  assert(expiringRes.status === 201)
  const expiring = await expiringRes.json()
  advanceMs(121_000)
  const expiredExchange = await app.request('/api/v1/handoff/exchange', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'X-Game-Key': 'game-key-1',
    },
    body: JSON.stringify({ code: expiring.code }),
  })
  assert(expiredExchange.status === 401)
})

Deno.test('rounds start enforces hourly rate limit and submit validates evidence > 4KB and anti-cheat', async () => {
  const { app, advanceMs } = makeTestHarness()

  const start1 = await app.request('/api/v1/sdk/rounds/start', {
    method: 'POST',
    headers: {
      'X-Game-Key': 'game-key-1',
      Authorization: 'Bearer player-sgt-token',
    },
  })
  assert(start1.status === 201)
  const round1 = await start1.json()
  assert(typeof round1.sessionId === 'string')
  assert(/^[0-9a-f]{32}$/.test(round1.nonce))

  // Oversized evidence (> 4096 bytes) -> 400 BAD_REQUEST
  const bigEvidenceRes = await app.request('/api/v1/sdk/rounds/submit', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'X-Game-Key': 'game-key-1',
      Authorization: 'Bearer player-sgt-token',
    },
    body: JSON.stringify({
      sessionId: round1.sessionId,
      nonce: round1.nonce,
      outcome: 'win',
      score: 100,
      durationMs: 10_000,
      evidence: { blob: 'x'.repeat(4_100) },
    }),
  })
  assert(bigEvidenceRes.status === 400)
  assert((await bigEvidenceRes.json()).error.code === 'BAD_REQUEST')

  // Too-short server elapsed time -> 422 SESSION_REJECTED
  const shortRes = await app.request('/api/v1/sdk/rounds/submit', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'X-Game-Key': 'game-key-1',
      Authorization: 'Bearer player-sgt-token',
    },
    body: JSON.stringify({
      sessionId: round1.sessionId,
      nonce: round1.nonce,
      outcome: 'win',
      score: 100,
      durationMs: 10_000,
      evidence: { stage: 1 },
    }),
  })
  assert(shortRes.status === 422)
  assert((await shortRes.json()).error.code === 'SESSION_REJECTED')

  // Second round within hour succeeds, third hits 429 RATE_LIMITED
  advanceMs(6_000)
  const start2 = await app.request('/api/v1/sdk/rounds/start', {
    method: 'POST',
    headers: {
      'X-Game-Key': 'game-key-1',
      Authorization: 'Bearer player-sgt-token',
    },
  })
  assert(start2.status === 201)

  const start3 = await app.request('/api/v1/sdk/rounds/start', {
    method: 'POST',
    headers: {
      'X-Game-Key': 'game-key-1',
      Authorization: 'Bearer player-sgt-token',
    },
  })
  assert(start3.status === 429)
  assert((await start3.json()).error.code === 'RATE_LIMITED')
})

Deno.test('SGT wallet earns $AZC with idempotent replay, daily cap clamping, and 429 AZC_CAP_REACHED', async () => {
  const { app, repo, advanceMs } = makeTestHarness()

  // Start round 1
  const r1 = await (await app.request('/api/v1/sdk/rounds/start', {
    method: 'POST',
    headers: {
      'X-Game-Key': 'game-key-1',
      Authorization: 'Bearer player-sgt-token',
    },
  })).json()

  advanceMs(10_000)
  const payload1 = {
    sessionId: r1.sessionId,
    nonce: r1.nonce,
    outcome: 'win',
    score: 500,
    durationMs: 10_000,
    evidence: { stage: 1 },
  }
  const sub1Res = await app.request('/api/v1/sdk/rounds/submit', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'X-Game-Key': 'game-key-1',
      Authorization: 'Bearer player-sgt-token',
    },
    body: JSON.stringify(payload1),
  })
  assert(sub1Res.status === 200)
  const sub1 = await sub1Res.json()
  assert(sub1.status === 'confirmed')
  assert(sub1.grant.requested === 30 && sub1.grant.awarded === 30)
  assert(sub1.grant.capReached === false && sub1.grant.seekerVerified === true)
  assert(sub1.grant.azc.balance === 30 && sub1.grant.azc.earnedToday === 30)
  assert(sub1.grant.azc.dailyCap === 50)

  // Identical replay returns 200 without double-crediting
  const replayRes = await app.request('/api/v1/sdk/rounds/submit', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'X-Game-Key': 'game-key-1',
      Authorization: 'Bearer player-sgt-token',
    },
    body: JSON.stringify(payload1),
  })
  assert(replayRes.status === 200)
  const replay = await replayRes.json()
  assert(replay.grant.azc.balance === 30 && repo.ledgerEntries.length === 1)

  // Conflicting replay -> 422 SESSION_REJECTED
  const conflictRes = await app.request('/api/v1/sdk/rounds/submit', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'X-Game-Key': 'game-key-1',
      Authorization: 'Bearer player-sgt-token',
    },
    body: JSON.stringify({ ...payload1, score: 9_999 }),
  })
  assert(conflictRes.status === 422)
  assert((await conflictRes.json()).error.code === 'SESSION_REJECTED')

  // Round 2 partially clamped to remaining 20 $AZC
  const r2 = await (await app.request('/api/v1/sdk/rounds/start', {
    method: 'POST',
    headers: {
      'X-Game-Key': 'game-key-1',
      Authorization: 'Bearer player-sgt-token',
    },
  })).json()
  advanceMs(10_000)
  const sub2Res = await app.request('/api/v1/sdk/rounds/submit', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'X-Game-Key': 'game-key-1',
      Authorization: 'Bearer player-sgt-token',
    },
    body: JSON.stringify({
      sessionId: r2.sessionId,
      nonce: r2.nonce,
      outcome: 'complete',
      score: 400,
      durationMs: 10_000,
      evidence: null,
    }),
  })
  assert(sub2Res.status === 200)
  const sub2 = await sub2Res.json()
  assert(sub2.grant.requested === 30 && sub2.grant.awarded === 20)
  assert(sub2.grant.capReached === true && sub2.grant.azc.balance === 50)

  // Advance past hourly rate limit window (still same UTC day) -> round 3 hits 429 AZC_CAP_REACHED
  advanceMs(3_601_000)
  const r3 = await (await app.request('/api/v1/sdk/rounds/start', {
    method: 'POST',
    headers: {
      'X-Game-Key': 'game-key-1',
      Authorization: 'Bearer player-sgt-token',
    },
  })).json()
  advanceMs(10_000)
  const sub3Res = await app.request('/api/v1/sdk/rounds/submit', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'X-Game-Key': 'game-key-1',
      Authorization: 'Bearer player-sgt-token',
    },
    body: JSON.stringify({
      sessionId: r3.sessionId,
      nonce: r3.nonce,
      outcome: 'win',
      score: 600,
      durationMs: 10_000,
      evidence: null,
    }),
  })
  assert(sub3Res.status === 429)
  const sub3 = await sub3Res.json()
  assert(sub3.error.code === 'AZC_CAP_REACHED')
  assert(sub3.azc.balance === 50 && sub3.azc.earnedToday === 50)
})

Deno.test('non-SGT wallet completes rounds with 0 $AZC and zero ledger writes', async () => {
  const { app, repo, advanceMs } = makeTestHarness()

  const r1 = await (await app.request('/api/v1/sdk/rounds/start', {
    method: 'POST',
    headers: {
      'X-Game-Key': 'game-key-1',
      Authorization: 'Bearer player-nosgt-token',
    },
  })).json()

  advanceMs(10_000)
  const subRes = await app.request('/api/v1/sdk/rounds/submit', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'X-Game-Key': 'game-key-1',
      Authorization: 'Bearer player-nosgt-token',
    },
    body: JSON.stringify({
      sessionId: r1.sessionId,
      nonce: r1.nonce,
      outcome: 'win',
      score: 777,
      durationMs: 10_000,
      evidence: { ok: true },
    }),
  })
  assert(subRes.status === 200)
  const sub = await subRes.json()
  assert(sub.status === 'confirmed')
  assert(sub.grant.requested === 0 && sub.grant.awarded === 0)
  assert(sub.grant.capReached === false && sub.grant.seekerVerified === false)
  assert(sub.grant.azc.balance === 0 && sub.grant.azc.earnedToday === 0)
  assert(repo.ledgerEntries.length === 0)
})

function nativeHarness(enabled = true) {
  const now = Date.parse('2026-12-21T12:00:00Z')
  const repo = createMemorySdkRepository(() => now)
  let active = true
  let playerChecks = 0
  repo.getAndroidRegistration = (_gameId, version) => {
    if (!active && version !== undefined) {
      throw new SdkRepositoryError('LOGIN_REGISTRATION_CHANGED')
    }
    return Promise.resolve(
      active
        ? { gameId: GAME_1.id, registrationVersion: 1, status: 'active' }
        : null,
    )
  }
  const create = repo.createHandoff.bind(repo)
  let creates = 0
  repo.createHandoff = (input) => {
    creates++
    if (!active && input.registrationVersion !== undefined) {
      throw new SdkRepositoryError('LOGIN_REGISTRATION_CHANGED')
    }
    return create(input)
  }
  const app = createSdkApp({
    enabled: true,
    nativeLoginEnabled: enabled,
    repository: repo,
    sdkTokenSecret: SDK_SECRET,
    now: () => now,
    verifyPlayerToken(token) {
      playerChecks++
      if (token === 'player-sgt-token') return Promise.resolve(SGT_PLAYER)
      throw new Error('unauthorized')
    },
  })
  return {
    app,
    repo,
    now,
    revoke() {
      active = false
    },
    creates: () => creates,
    playerChecks: () => playerChecks,
  }
}
const nativeBody = () => ({
  gameId: GAME_1.id,
  purpose: 'auth',
  payload: { loginState: 'a'.repeat(64) },
  androidLogin: { protocolVersion: 1, registrationVersion: 1 },
})
function nativeCreate(app: ReturnType<typeof createSdkApp>, body: unknown) {
  return app.request('/api/v1/handoff/create', {
    method: 'POST',
    headers: {
      Authorization: 'Bearer player-sgt-token',
      'Content-Type': 'application/json',
    },
    body: JSON.stringify(body),
  })
}
Deno.test('native create rejects malformed-present schema without issuing or downgrading', async () => {
  const h = nativeHarness()
  for (
    const value of [
      null,
      [],
      false,
      {},
      { protocolVersion: 2, registrationVersion: 1 },
      { protocolVersion: 1, registrationVersion: 0 },
      { protocolVersion: 1, registrationVersion: '1' },
      { protocolVersion: 1, registrationVersion: 1, extra: true },
    ]
  ) {
    const response = await nativeCreate(h.app, {
      ...nativeBody(),
      androidLogin: value,
    })
    assert(response.status === 400)
  }
  for (
    const patch of [{ purpose: 'checkout' }, { payload: {} }, {
      payload: { loginState: 'A'.repeat(64) },
    }, { payload: { loginState: 7 } }]
  ) {
    assert(
      (await nativeCreate(h.app, { ...nativeBody(), ...patch })).status === 400,
    )
  }
  assert(h.creates() === 0)
  assert(
    (await nativeCreate(nativeHarness(false).app, nativeBody())).status === 503,
  )
  h.revoke()
  assert((await nativeCreate(h.app, nativeBody())).status === 409)
})
Deno.test('native exchange binds signed registration version and rejects revoked auth without Player fallback', async () => {
  const h = nativeHarness()
  const created = await (await nativeCreate(h.app, nativeBody())).json()
  const response = await h.app.request('/api/v1/handoff/exchange', {
    method: 'POST',
    headers: { 'X-Game-Key': 'game-key-1', 'Content-Type': 'application/json' },
    body: JSON.stringify({ code: created.code }),
  })
  assert(response.status === 200)
  const body = await response.json()
  assert(body.androidLogin.registrationVersion === 1)
  const claims = await verifySdkToken(SDK_SECRET, body.sdkToken, h.now)
  assert(claims?.registrationVersion === 1)
  h.revoke()
  const before = h.playerChecks()
  const rejected = await h.app.request('/api/v1/sdk/rounds/start', {
    method: 'POST',
    headers: {
      'X-Game-Key': 'game-key-1',
      Authorization: 'Bearer ' + body.sdkToken,
    },
  })
  assert(rejected.status === 401)
  assert(h.playerChecks() === before)
})
Deno.test('registration reads distinguish native invalidation, Player missing and disabled config', async () => {
  const h = nativeHarness()
  const path = '/api/v1/sdk/android-registration/' + GAME_1.id
  assert(
    (await h.app.request(path, {
      headers: { Authorization: 'Bearer player-sgt-token' },
    })).status === 200,
  )
  h.revoke()
  assert(
    (await h.app.request(path, {
      headers: { Authorization: 'Bearer player-sgt-token' },
    })).status === 404,
  )
  const token = await issueSdkToken(SDK_SECRET, {
    ...SGT_PLAYER,
    gameId: GAME_1.id,
    registrationVersion: 1,
  }, h.now)
  assert(
    (await h.app.request(path, {
      headers: { Authorization: 'Bearer ' + token, 'X-Game-Key': 'game-key-1' },
    })).status === 401,
  )
  assert((await nativeHarness(false).app.request(path)).status === 503)
})

Deno.test('native version is propagated to atomic round mutations and database uncertainty stays 500', async () => {
  const h = nativeHarness()
  const token = await issueSdkToken(SDK_SECRET, {
    ...SGT_PLAYER,
    gameId: GAME_1.id,
    registrationVersion: 1,
  }, h.now)
  const headers = {
    'X-Game-Key': 'game-key-1',
    Authorization: 'Bearer ' + token,
    'Content-Type': 'application/json',
  }
  const start = h.repo.startRound.bind(h.repo)
  h.repo.startRound = (input) => {
    assert(input.registrationVersion === 1)
    return start(input)
  }
  const response = await h.app.request('/api/v1/sdk/rounds/start', {
    method: 'POST',
    headers,
  })
  assert(response.status === 201)
  const round = await response.json()
  h.repo.submitRound = (input) => {
    assert(input.registrationVersion === 1)
    throw new SdkRepositoryError('LOGIN_REGISTRATION_CHANGED')
  }
  assert(
    (await h.app.request('/api/v1/sdk/rounds/submit', {
      method: 'POST',
      headers,
      body: JSON.stringify({
        sessionId: round.sessionId,
        nonce: round.nonce,
        outcome: 'complete',
        score: 1,
        durationMs: 5000,
        evidence: null,
      }),
    })).status === 401,
  )
  h.repo.getAndroidRegistration = () => {
    throw new Error('synthetic private database detail')
  }
  const failed = await h.app.request('/api/v1/sdk/rounds/start', {
    method: 'POST',
    headers,
  })
  assert(failed.status === 500)
  assert(!(await failed.text()).includes('private database'))
})
Deno.test('malformed signed native claim cannot downgrade to Player authentication', async () => {
  const h = nativeHarness()
  const token = await issueSdkToken(SDK_SECRET, {
    ...SGT_PLAYER,
    gameId: GAME_1.id,
    registrationVersion: 0,
  }, h.now)
  const before = h.playerChecks()
  assert(
    (await h.app.request('/api/v1/sdk/rounds/start', {
      method: 'POST',
      headers: { 'X-Game-Key': 'game-key-1', Authorization: 'Bearer ' + token },
    })).status === 401,
  )
  assert(h.playerChecks() === before)
})

Deno.test('registration response remains version-guarded across revoke and reprovision', async () => {
  const h = nativeHarness()
  const token = await issueSdkToken(SDK_SECRET, {
    ...SGT_PLAYER,
    gameId: GAME_1.id,
    registrationVersion: 1,
  }, h.now)
  let reads = 0
  h.repo.getAndroidRegistration = (_gameId, expectedVersion) => {
    assert(
      expectedVersion === 1,
      'Every native-authorized read must retain expected version',
    )
    if (++reads === 1) {
      return Promise.resolve({ gameId: GAME_1.id, registrationVersion: 1 })
    }
    throw new SdkRepositoryError('LOGIN_REGISTRATION_CHANGED')
  }
  const response = await h.app.request(
    '/api/v1/sdk/android-registration/' + GAME_1.id,
    {
      headers: { Authorization: 'Bearer ' + token, 'X-Game-Key': 'game-key-1' },
    },
  )
  assert(response.status === 401)
  assert(reads === 2)
})
Deno.test('malformed JWT JSON payload on registration read returns unauthorized, not internal', async () => {
  const h = nativeHarness()
  for (const token of ['a.ew.c', 'a.Ww.c']) {
    const response = await h.app.request(
      '/api/v1/sdk/android-registration/' + GAME_1.id,
      {
        headers: {
          Authorization: 'Bearer ' + token,
          'X-Game-Key': 'game-key-1',
        },
      },
    )
    assert(response.status === 401)
  }
})

Deno.test('exchange resolves stable game identity after unpublish and preserves native401 versus legacy403', async () => {
  const h = nativeHarness()
  h.repo.resolveGameByKey = () => Promise.resolve(null)
  h.repo.resolveExchangeGameByKey = () => Promise.resolve(GAME_1)
  h.repo.exchangeHandoff = (code) => {
    throw new SdkRepositoryError(
      code.startsWith('a') ? 'LOGIN_REGISTRATION_CHANGED' : 'FORBIDDEN',
    )
  }
  for (
    const [code, status] of [['a'.repeat(64), 401], [
      'b'.repeat(64),
      403,
    ]] as const
  ) {
    const response = await h.app.request('/api/v1/handoff/exchange', {
      method: 'POST',
      headers: {
        'X-Game-Key': 'game-key-1',
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ code }),
    })
    assert(response.status === status)
  }
})
