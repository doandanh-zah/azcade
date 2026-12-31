import { createBuilderRuntime } from '../builder/auth/bootstrap.ts'
Deno.test('Discovery bootstrap defaults off and requires exact opt-in plus valid independent connection', async () => {
  for (const flag of [undefined, 'false', 'TRUE', '1', 'true']) {
    const values: Record<string, string | undefined> = {
      SOLANA_CLUSTER: 'devnet',
      LOBBY_DISCOVERY_ENABLED: flag,
      BUILDER_DATABASE_URL: flag === 'true' ? 'invalid://' : undefined,
    }
    const runtime = await createBuilderRuntime((k) => values[k])
    try {
      const response = await runtime.fetch(
        new Request('http://localhost/api/v1/catalog/discovery'),
      )
      if (
        response.status !== 503 ||
        (await response.json()).error.code !== 'LOBBY_DATA_NOT_CONFIGURED'
      ) throw new Error('Discovery gate bypass')
      if (
        (await runtime.fetch(new Request('http://localhost/api/v1/health')))
          .status !== 200
      ) throw new Error('Health blocked')
    } finally {
      await runtime.close()
    }
  }
})
