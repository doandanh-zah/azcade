import { createSdkPostgresRepository, SdkRepositoryError } from './postgres.ts'

// Only an explicitly supplied disposable SSD database is used by this suite.
const canRead = Deno.permissions.querySync({
  name: 'env',
  variable: 'AZCADE_SDK_TEST_DATABASE_URL',
}).state === 'granted'
const connection = canRead
  ? Deno.env.get('AZCADE_SDK_TEST_DATABASE_URL')
  : undefined
const gameId = canRead ? Deno.env.get('AZCADE_SDK_TEST_GAME_ID') : undefined
function assert(value: unknown, message: string): asserts value {
  if (!value) throw new Error(message)
}
function code() {
  return crypto.randomUUID().replaceAll('-', '') +
    crypto.randomUUID().replaceAll('-', '')
}
Deno.test({
  name:
    'disposable PostgreSQL SDK adapter preserves JSON and native binding across atomic operations',
  ignore: !connection || !gameId,
  async fn() {
    const repo = createSdkPostgresRepository(connection!, { localTest: true })
    try {
      const registration = await repo.getAndroidRegistration!(gameId!)
      assert(
        registration,
        'Explicit fixture must have a provisioned registration',
      )
      const version = Number(registration.registrationVersion)
      const payload = { loginState: 'a'.repeat(64), nested: { check: true } }
      const base = {
        gameId: gameId!,
        code: code(),
        purpose: 'auth' as const,
        wallet: '1'.repeat(32),
        sgtMint: null,
        payload,
        ttlSeconds: 120,
      }
      const handoff = await repo.createHandoff({
        ...base,
        registrationVersion: version,
      })
      assert(
        handoff.registrationVersion === version,
        'Native generation must survive row mapping',
      )
      assert(
        JSON.stringify(handoff.payload.nested) ===
          JSON.stringify(payload.nested),
        'JSONB payload must remain an object, not encoded JSON text',
      )
      try {
        await repo.exchangeHandoff(handoff.code, gameId!, false)
        throw Error('Disabled native exchange consumed a code')
      } catch (error) {
        assert(
          error instanceof SdkRepositoryError &&
            error.code === 'SDK_NOT_CONFIGURED',
          'Disabled exchange must fail closed',
        )
      }
      assert(
        (await repo.exchangeHandoff(handoff.code, gameId!, true))
          ?.registrationVersion === version,
        'Failed disabled exchange must preserve code',
      )
      const round = await repo.startRound({
        gameId: gameId!,
        wallet: base.wallet,
        sgtMint: null,
        nonce: crypto.randomUUID().replaceAll('-', ''),
        maxPerHour: 1000,
        registrationVersion: version,
      })
      const submission = {
        roundId: round.roundId,
        gameId: gameId!,
        wallet: base.wallet,
        nonce: round.nonce,
        outcome: 'complete' as const,
        score: 1,
        durationMs: 5000,
        evidence: { nested: { checkpoint: true } },
        minDurationMs: 0,
        azcReward: 0,
        dailyCap: 500,
        registrationVersion: version,
      }
      const first = await repo.submitRound(submission)
      const replay = await repo.submitRound(submission)
      assert(
        first.roundId === replay.roundId && first.azcAwarded === 0,
        'Native identical replay must preserve the zero-SGT award',
      )
      const legacy = await repo.createHandoff({ ...base, code: code() })
      const exchanged = await repo.exchangeHandoff(legacy.code, gameId!, false)
      assert(
        JSON.stringify(exchanged?.payload.nested) ===
          JSON.stringify(payload.nested),
        'Legacy JSON payload must preserve its object structure',
      )
      const legacyRound = await repo.startRound({
        gameId: gameId!,
        wallet: base.wallet,
        sgtMint: null,
        nonce: crypto.randomUUID().replaceAll('-', ''),
        maxPerHour: 1000,
      })
      const legacySubmission = {
        ...submission,
        roundId: legacyRound.roundId,
        nonce: legacyRound.nonce,
        registrationVersion: undefined,
      }
      assert(
        (await repo.submitRound(legacySubmission)).status === 'confirmed',
        'Legacy JSON evidence accepted',
      )
      assert(
        (await repo.submitRound(legacySubmission)).status === 'confirmed',
        'Legacy JSON evidence replay remains identical',
      )
    } finally {
      await repo.close()
    }
  },
})
