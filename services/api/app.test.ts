import { createApp, readEnvironment } from './app.ts'

function assert(condition: boolean, message: string): asserts condition {
  if (!condition) throw new Error(message)
}

Deno.test('public health works before program deployment', async () => {
  const environment = readEnvironment((key) =>
    key === 'SOLANA_CLUSTER' ? 'devnet' : undefined
  )
  const response = await createApp(environment).request('/api/v1/health')
  assert(response.status === 200, 'Health must be public')
  const body = await response.json()
  assert(body.ok === true && body.cluster === 'devnet', 'Health shape')
  assert(
    body.programId === null,
    'Missing program is null, not a fabricated ID',
  )
})

Deno.test('health includes the configured program public key', async () => {
  // A public, synthetic 32-byte fixture with no associated keypair.
  const programId = '11111111111111111111111111111111'
  const environment = readEnvironment((key) =>
    key === 'SOLANA_CLUSTER' ? 'devnet' : programId
  )
  const response = await createApp(environment).request('/api/v1/health')
  assert((await response.json()).programId === programId, 'Configured program')
})

Deno.test('startup rejects missing or unsupported clusters', () => {
  for (const cluster of [undefined, 'mainnet-beta', 'testnet', '']) {
    let rejected = false
    try {
      readEnvironment(() => cluster)
    } catch {
      rejected = true
    }
    assert(rejected, 'Invalid cluster must fail closed')
  }
})

Deno.test('startup rejects invalid program IDs without echoing values', () => {
  for (
    const programId of [
      'not-a-key',
      '0'.repeat(32),
      '1'.repeat(33),
      'z'.repeat(44),
    ]
  ) {
    let message = ''
    try {
      readEnvironment((key) => key === 'SOLANA_CLUSTER' ? 'devnet' : programId)
    } catch (error) {
      message = error instanceof Error ? error.message : ''
    }
    assert(
      message === 'AZCADE_PROGRAM_ID must be a Solana public key',
      'Invalid program',
    )
  }
})

Deno.test('unknown routes and methods return the API error envelope', async () => {
  const app = createApp({ cluster: 'devnet', programId: null })
  for (
    const [path, method] of [['/api/v1/me', 'GET'], ['/api/v1/health', 'POST']]
  ) {
    const response = await app.request(path, { method })
    const body = await response.json()
    assert(
      response.status === 404 && body.error.code === 'NOT_FOUND',
      'Unknown route',
    )
    assert(
      response.headers.get('content-type')?.includes('application/json') ===
        true,
      'JSON error',
    )
  }
})
