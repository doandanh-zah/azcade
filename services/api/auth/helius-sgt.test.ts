import {
  createHeliusSgtVerifier,
  readHeliusSgtConfig,
  TOKEN_2022_PROGRAM_ID,
} from './helius-sgt.ts'

function assert(
  condition: unknown,
  message = 'Assertion failed',
): asserts condition {
  if (!condition) throw new Error(message)
}

async function assertThrows(work: () => Promise<unknown>, message?: string) {
  let threw = false
  try {
    await work()
  } catch {
    threw = true
  }
  assert(threw, message ?? 'Expected promise to reject')
}

const alphabet = '123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz'
function syntheticPubkey(fill: number): string {
  const bytes = new Uint8Array(32).fill(fill)
  let value = 0n
  for (const byte of bytes) value = value * 256n + BigInt(byte)
  let result = ''
  while (value) {
    result = alphabet[Number(value % 58n)] + result
    value /= 58n
  }
  for (const byte of bytes) {
    if (byte) break
    result = '1' + result
  }
  return result
}

// Synthetic 32-byte base58 public keys (no associated keypairs).
const WALLET = syntheticPubkey(1)
const OTHER_WALLET = syntheticPubkey(2)
const COLLECTION_MINT = syntheticPubkey(3)
const GROUP_AUTHORITY = syntheticPubkey(4)
const SGT_MINT = syntheticPubkey(5)
const LEGACY_SPL_PROGRAM = 'TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA'

function sgtAsset(overrides: Record<string, unknown> = {}) {
  return {
    id: SGT_MINT,
    burnt: false,
    ownership: { owner: WALLET },
    token_info: { token_program: TOKEN_2022_PROGRAM_ID },
    grouping: [{ group_key: 'collection', group_value: COLLECTION_MINT }],
    authorities: [{ address: GROUP_AUTHORITY, scopes: ['full'] }],
    ...overrides,
  }
}

Deno.test('readHeliusSgtConfig validates HTTPS RPC URL and Solana public keys', () => {
  const valid = readHeliusSgtConfig((key) => {
    if (key === 'HELIUS_MAINNET_RPC_URL') {
      return 'https://mainnet.helius-rpc.example.invalid/?api-key=synthetic'
    }
    if (key === 'SGT_COLLECTION_MINT') return COLLECTION_MINT
    if (key === 'SGT_GROUP_AUTHORITY') return GROUP_AUTHORITY
    return undefined
  })
  assert(valid.sgtCollectionMint === COLLECTION_MINT)
  assert(valid.sgtGroupAuthority === GROUP_AUTHORITY)

  const badConfigs: Array<Record<string, string | undefined>> = [
    { HELIUS_MAINNET_RPC_URL: undefined, SGT_COLLECTION_MINT: COLLECTION_MINT },
    {
      HELIUS_MAINNET_RPC_URL: 'http://mainnet.helius-rpc.example.invalid',
      SGT_COLLECTION_MINT: COLLECTION_MINT,
    },
    {
      HELIUS_MAINNET_RPC_URL: 'https://user:pass@mainnet.example.invalid',
      SGT_COLLECTION_MINT: COLLECTION_MINT,
    },
    {
      HELIUS_MAINNET_RPC_URL: 'https://mainnet.example.invalid',
      SGT_COLLECTION_MINT: 'not-a-pubkey',
    },
    {
      HELIUS_MAINNET_RPC_URL: 'https://mainnet.example.invalid',
      SGT_COLLECTION_MINT: COLLECTION_MINT,
      SGT_GROUP_AUTHORITY: 'not-a-pubkey',
    },
  ]
  for (const env of badConfigs) {
    let threw = false
    try {
      readHeliusSgtConfig((key) => env[key])
    } catch {
      threw = true
    }
    assert(threw, 'Invalid Helius SGT config must fail closed')
  }
})

Deno.test('verifySgt returns SGT mint for genuine Token-2022 Seeker Genesis Token', async () => {
  let calledMethod = ''
  let calledOwner = ''
  const verifySgt = createHeliusSgtVerifier({
    rpcUrl: 'https://mainnet.helius-rpc.example.invalid',
    sgtCollectionMint: COLLECTION_MINT,
    sgtGroupAuthority: GROUP_AUTHORITY,
    fetch: (_input, init) => {
      const parsed = JSON.parse(String(init?.body))
      calledMethod = parsed.method
      calledOwner = parsed.params.ownerAddress
      return Promise.resolve(
        new Response(
          JSON.stringify({
            jsonrpc: '2.0',
            id: parsed.id,
            result: { items: [sgtAsset()] },
          }),
          { status: 200, headers: { 'content-type': 'application/json' } },
        ),
      )
    },
  })

  const mint = await verifySgt(WALLET)
  assert(mint === SGT_MINT, 'Must return verified SGT mint')
  assert(calledMethod === 'getAssetsByOwner', 'Must call DAS getAssetsByOwner')
  assert(calledOwner === WALLET, 'Must query exact proven wallet')
})

Deno.test('verifySgt paginates until eligible SGT is found', async () => {
  let pages = 0
  const verifySgt = createHeliusSgtVerifier({
    rpcUrl: 'https://mainnet.helius-rpc.example.invalid',
    sgtCollectionMint: COLLECTION_MINT,
    pageLimit: 1,
    fetch: (_input, init) => {
      pages++
      const parsed = JSON.parse(String(init?.body))
      const items = parsed.params.page === 1
        ? [
          sgtAsset({
            grouping: [{ group_key: 'collection', group_value: OTHER_WALLET }],
          }),
        ]
        : [
          sgtAsset({
            grouping: [{ group_key: 'group', group_value: COLLECTION_MINT }],
          }),
        ]
      return Promise.resolve(
        new Response(
          JSON.stringify({ jsonrpc: '2.0', id: parsed.id, result: { items } }),
          { status: 200 },
        ),
      )
    },
  })

  const mint = await verifySgt(WALLET)
  assert(mint === SGT_MINT && pages === 2)
})

Deno.test('verifySgt returns null for absent, burnt, wrong-owner, legacy-SPL, or wrong-authority assets', async () => {
  const ineligibleCases = [
    [],
    [sgtAsset({ burnt: true })],
    [sgtAsset({ ownership: { owner: OTHER_WALLET } })],
    [sgtAsset({ token_info: { token_program: LEGACY_SPL_PROGRAM } })],
    [sgtAsset({
      grouping: [{ group_key: 'collection', group_value: OTHER_WALLET }],
    })],
    [sgtAsset({ authorities: [{ address: OTHER_WALLET }] })],
  ]

  for (const items of ineligibleCases) {
    const verifySgt = createHeliusSgtVerifier({
      rpcUrl: 'https://mainnet.helius-rpc.example.invalid',
      sgtCollectionMint: COLLECTION_MINT,
      sgtGroupAuthority: GROUP_AUTHORITY,
      fetch: () =>
        Promise.resolve(
          new Response(
            JSON.stringify({ jsonrpc: '2.0', id: '1', result: { items } }),
            { status: 200 },
          ),
        ),
    })
    const mint = await verifySgt(WALLET)
    assert(mint === null, 'Ineligible asset must not verify as SGT')
  }
})

Deno.test('verifySgt fails closed by throwing on network, HTTP, JSON-RPC, or malformed responses', async () => {
  const brokenFetchers: Array<typeof fetch> = [
    () => Promise.reject(new Error('network down')),
    () => Promise.resolve(new Response('upstream error', { status: 500 })),
    () => Promise.resolve(new Response('rate limited', { status: 429 })),
    () => Promise.resolve(new Response('not-json', { status: 200 })),
    () =>
      Promise.resolve(
        new Response(
          JSON.stringify({
            jsonrpc: '2.0',
            id: '1',
            error: { code: -32000, message: 'RPC failure' },
          }),
          { status: 200 },
        ),
      ),
    () =>
      Promise.resolve(
        new Response(
          JSON.stringify({ jsonrpc: '2.0', id: '1', result: { items: 'bad' } }),
          { status: 200 },
        ),
      ),
  ]

  for (const fetcher of brokenFetchers) {
    const verifySgt = createHeliusSgtVerifier({
      rpcUrl: 'https://mainnet.helius-rpc.example.invalid',
      sgtCollectionMint: COLLECTION_MINT,
      fetch: fetcher,
    })
    await assertThrows(
      () => verifySgt(WALLET),
      'Upstream error must throw so core.ts maps it to INTERNAL 500',
    )
  }
})
