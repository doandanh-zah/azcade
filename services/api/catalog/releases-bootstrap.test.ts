import { createBuilderRuntime } from '../builder/auth/bootstrap.ts'

Deno.test('release bootstrap requires exact opt-in and usable database configuration', async () => {
  for (const flag of [undefined, 'false', 'TRUE', '1', 'true']) {
    const values: Record<string, string | undefined> = {
      SOLANA_CLUSTER: 'devnet',
      LOBBY_RELEASES_ENABLED: flag,
    }
    const runtime = await createBuilderRuntime((key) => values[key])
    try {
      const response = await runtime.fetch(
        new Request('http://localhost/api/v1/catalog/releases'),
      )
      if (
        response.status !== 503 ||
        (await response.json()).error.code !== 'LOBBY_DATA_NOT_CONFIGURED'
      ) {
        throw new Error(
          'Release provider must fail closed without configuration',
        )
      }
      const health = await runtime.fetch(
        new Request('http://localhost/api/v1/health'),
      )
      if (health.status !== 200) throw new Error('Health must remain available')
    } finally {
      await runtime.close()
    }
  }
})
