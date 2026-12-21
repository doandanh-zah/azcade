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

function encodeBase58(bytes: Uint8Array): string {
  let value = 0n
  for (const byte of bytes) value = value * 256n + BigInt(byte)
  let result = ''
  while (value > 0n) {
    result = alphabet[Number(value % 58n)] + result
    value /= 58n
  }
  for (const byte of bytes) {
    if (byte) break
    result = '1' + result
  }
  return result
}

function decodeBase58(value: string): Uint8Array {
  let decoded = 0n
  for (const character of value) {
    const digit = alphabet.indexOf(character)
    assert(digit !== -1, `Invalid base58 character: ${character}`)
    decoded = decoded * 58n + BigInt(digit)
  }
  let leadingZeros = 0
  while (leadingZeros < value.length && value[leadingZeros] === '1') {
    leadingZeros += 1
  }
  const tail: number[] = []
  while (decoded > 0n) {
    tail.push(Number(decoded & 0xffn))
    decoded >>= 8n
  }
  assert(leadingZeros + tail.length === 32, 'Expected 32-byte Solana pubkey')
  const bytes = new Uint8Array(32)
  for (let i = 0; i < tail.length; i += 1) {
    bytes[31 - i] = tail[i]
  }
  return bytes
}

function encodeBase64(bytes: Uint8Array): string {
  let binary = ''
  for (const byte of bytes) {
    binary += String.fromCharCode(byte)
  }
  return btoa(binary)
}

function syntheticPubkey(seed: number): string {
  const bytes = new Uint8Array(32)
  bytes.fill((seed % 250) + 1)
  bytes[0] = (seed >> 8) & 0xff
  bytes[1] = seed & 0xff
  if (bytes[0] === 0 && bytes[1] === 0) bytes[1] = 1
  return encodeBase58(bytes)
}

// Public SGT constants from Solana Mobile spec + synthetic test pubkeys.
const SGT_COLLECTION_MINT = 'GT22s89nU4iWFkNXj1Bw6uYhJJWDRPpShHt4Bk8f99Te'
const SGT_GROUP_AUTHORITY = 'GT2zuHVaZQYZSyQMgJPLzsamycpzywxmvnsGxbPrwVb'
const WALLET = syntheticPubkey(1)
const OTHER_WALLET = syntheticPubkey(2)
const OTHER_GROUP = syntheticPubkey(3)
const OTHER_AUTHORITY = syntheticPubkey(4)
const SGT_MINT = syntheticPubkey(5)
const METADATA_ADDR = syntheticPubkey(6)
const LEGACY_SPL_PROGRAM = 'TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA'

// Canonical ExtensionType: GroupMemberPointer=22, TokenGroupMember=23.
// https://github.com/solana-program/token-2022/blob/b5b7511e5d4f19a6a118b858d83a7fe3b0017b1e/interface/src/extension/mod.rs
// TokenGroupMember layout: mint[32], group[32], member_number[8].
// https://github.com/solana-program/token-group/blob/19001a7d03207c711115fca4fb410491b6afa2ea/interface/src/state.rs
interface TlvEntry {
  type: number
  data: Uint8Array
  declaredLength?: number
}

function buildMetadataPointerData(
  authority: string | null,
  metadataAddress: string | null,
): Uint8Array {
  const data = new Uint8Array(64)
  if (authority !== null) {
    data.set(decodeBase58(authority), 0)
  }
  if (metadataAddress !== null) {
    data.set(decodeBase58(metadataAddress), 32)
  }
  return data
}

function buildTokenGroupMemberData(
  mint: string,
  group: string,
  memberNumber = 1n,
): Uint8Array {
  const data = new Uint8Array(72)
  data.set(decodeBase58(mint), 0)
  data.set(decodeBase58(group), 32)
  new DataView(data.buffer).setBigUint64(64, memberNumber, true)
  return data
}

function buildToken2022MintBase64(options: {
  mintAuthority?: string | null
  supply?: bigint
  decimals?: number
  isInitialized?: number
  accountType?: number
  extensions?: TlvEntry[]
  trailingZeroPadding?: number
}): string {
  const extensions = options.extensions ?? []
  let tlvSize = 0
  for (const ext of extensions) {
    tlvSize += 4 + ext.data.length
  }
  const trailing = options.trailingZeroPadding ?? 0
  const totalLength = 166 + tlvSize + trailing
  const bytes = new Uint8Array(totalLength)
  const view = new DataView(bytes.buffer)

  // Base Mint (0..82)
  if (options.mintAuthority) {
    view.setUint32(0, 1, true)
    bytes.set(decodeBase58(options.mintAuthority), 4)
  } else {
    view.setUint32(0, 0, true)
  }
  view.setBigUint64(36, options.supply ?? 1n, true)
  bytes[44] = options.decimals ?? 0
  bytes[45] = options.isInitialized ?? 1

  // Token-2022 AccountType at byte 165
  bytes[165] = options.accountType ?? 1

  // TLV entries starting at byte 166
  let offset = 166
  for (const ext of extensions) {
    view.setUint16(offset, ext.type, true)
    view.setUint16(offset + 2, ext.declaredLength ?? ext.data.length, true)
    bytes.set(ext.data, offset + 4)
    offset += 4 + ext.data.length
  }

  return encodeBase64(bytes)
}

function tokenAccountEntry(options: {
  mint: string
  owner?: string
  amount?: string
  programOwner?: string
  state?: 'initialized' | 'frozen'
}) {
  return {
    pubkey: syntheticPubkey(99),
    account: {
      owner: options.programOwner ?? TOKEN_2022_PROGRAM_ID,
      data: {
        parsed: {
          type: 'account',
          info: {
            mint: options.mint,
            owner: options.owner ?? WALLET,
            state: options.state ?? 'frozen',
            tokenAmount: {
              amount: options.amount ?? '1',
              decimals: 0,
              uiAmountString: options.amount ?? '1',
            },
          },
        },
      },
    },
  }
}

function mintAccountValue(
  base64Data: string,
  owner = TOKEN_2022_PROGRAM_ID,
) {
  return {
    owner,
    data: [base64Data, 'base64'],
  }
}

function validSgtMintBase64(
  mint = SGT_MINT,
  options: {
    group?: string
    mintAuthority?: string | null
    metadataAuthority?: string | null
    isInitialized?: number
    accountType?: number
  } = {},
): string {
  return buildToken2022MintBase64({
    mintAuthority: options.mintAuthority === undefined
      ? SGT_GROUP_AUTHORITY
      : options.mintAuthority,
    isInitialized: options.isInitialized ?? 1,
    accountType: options.accountType ?? 1,
    extensions: [
      {
        type: 18,
        data: buildMetadataPointerData(
          options.metadataAuthority === undefined
            ? SGT_GROUP_AUTHORITY
            : options.metadataAuthority,
          METADATA_ADDR,
        ),
      },
      {
        type: 22,
        // GroupMemberPointer: authority[32], member_address[32].
        data: buildMetadataPointerData(SGT_GROUP_AUTHORITY, mint),
      },
      {
        type: 23,
        data: buildTokenGroupMemberData(
          mint,
          options.group ?? SGT_COLLECTION_MINT,
          42n,
        ),
      },
    ],
  })
}

Deno.test('readHeliusSgtConfig validates HTTPS RPC URL and Solana public keys', () => {
  const valid = readHeliusSgtConfig((key) => {
    if (key === 'HELIUS_MAINNET_RPC_URL') {
      return 'https://mainnet.helius-rpc.example.invalid/?api-key=synthetic'
    }
    if (key === 'SGT_COLLECTION_MINT') return SGT_COLLECTION_MINT
    if (key === 'SGT_GROUP_AUTHORITY') return SGT_GROUP_AUTHORITY
    return undefined
  })
  assert(valid.sgtCollectionMint === SGT_COLLECTION_MINT)
  assert(valid.sgtGroupAuthority === SGT_GROUP_AUTHORITY)

  const badConfigs: Array<Record<string, string | undefined>> = [
    {
      HELIUS_MAINNET_RPC_URL: undefined,
      SGT_COLLECTION_MINT: SGT_COLLECTION_MINT,
    },
    {
      HELIUS_MAINNET_RPC_URL: 'http://mainnet.helius-rpc.example.invalid',
      SGT_COLLECTION_MINT: SGT_COLLECTION_MINT,
    },
    {
      HELIUS_MAINNET_RPC_URL: 'https://user:pass@mainnet.example.invalid',
      SGT_COLLECTION_MINT: SGT_COLLECTION_MINT,
    },
    {
      HELIUS_MAINNET_RPC_URL: 'https://mainnet.example.invalid',
      SGT_COLLECTION_MINT: 'not-a-pubkey',
    },
    {
      HELIUS_MAINNET_RPC_URL: 'https://mainnet.example.invalid',
      SGT_COLLECTION_MINT: SGT_COLLECTION_MINT,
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

Deno.test('verifySgt returns SGT mint for valid frozen Token-2022 SGT with TLV extensions', async () => {
  const calls: Array<{ method: string; params: unknown[] }> = []
  const verifySgt = createHeliusSgtVerifier({
    rpcUrl: 'https://mainnet.helius-rpc.example.invalid',
    sgtCollectionMint: SGT_COLLECTION_MINT,
    sgtGroupAuthority: SGT_GROUP_AUTHORITY,
    fetch: (_input, init) => {
      const parsed = JSON.parse(String(init?.body))
      calls.push({ method: parsed.method, params: parsed.params })
      if (parsed.method === 'getTokenAccountsByOwner') {
        assert(parsed.params[0] === WALLET)
        assert(parsed.params[1].programId === TOKEN_2022_PROGRAM_ID)
        assert(parsed.params[2].encoding === 'jsonParsed')
        assert(parsed.params[2].commitment === 'confirmed')
        return Promise.resolve(
          new Response(
            JSON.stringify({
              jsonrpc: '2.0',
              id: parsed.id,
              result: {
                value: [
                  tokenAccountEntry({
                    mint: SGT_MINT,
                    amount: '1',
                    state: 'frozen',
                  }),
                ],
              },
            }),
            { status: 200 },
          ),
        )
      }
      if (parsed.method === 'getMultipleAccounts') {
        assert(
          parsed.params[0].length === 1 && parsed.params[0][0] === SGT_MINT,
        )
        assert(parsed.params[1].encoding === 'base64')
        assert(parsed.params[1].commitment === 'confirmed')
        return Promise.resolve(
          new Response(
            JSON.stringify({
              jsonrpc: '2.0',
              id: parsed.id,
              result: {
                value: [mintAccountValue(validSgtMintBase64(SGT_MINT))],
              },
            }),
            { status: 200 },
          ),
        )
      }
      throw new Error(`Unexpected RPC method: ${parsed.method}`)
    },
  })

  const mint = await verifySgt(WALLET)
  assert(mint === SGT_MINT, 'Must return verified SGT mint')
  assert(calls.length === 2)
  assert(calls[0].method === 'getTokenAccountsByOwner')
  assert(calls[1].method === 'getMultipleAccounts')
})

Deno.test('verifySgt accepts MetadataPointer authority when mintAuthority is None', async () => {
  const verifySgt = createHeliusSgtVerifier({
    rpcUrl: 'https://mainnet.helius-rpc.example.invalid',
    sgtCollectionMint: SGT_COLLECTION_MINT,
    sgtGroupAuthority: SGT_GROUP_AUTHORITY,
    fetch: (_input, init) => {
      const parsed = JSON.parse(String(init?.body))
      if (parsed.method === 'getTokenAccountsByOwner') {
        return Promise.resolve(
          new Response(
            JSON.stringify({
              jsonrpc: '2.0',
              id: parsed.id,
              result: { value: [tokenAccountEntry({ mint: SGT_MINT })] },
            }),
            { status: 200 },
          ),
        )
      }
      return Promise.resolve(
        new Response(
          JSON.stringify({
            jsonrpc: '2.0',
            id: parsed.id,
            result: {
              value: [
                mintAccountValue(
                  validSgtMintBase64(SGT_MINT, {
                    mintAuthority: null,
                    metadataAuthority: SGT_GROUP_AUTHORITY,
                  }),
                ),
              ],
            },
          }),
          { status: 200 },
        ),
      )
    },
  })

  const mint = await verifySgt(WALLET)
  assert(mint === SGT_MINT)
})

Deno.test('verifySgt batches more than 100 candidate mints across multiple getMultipleAccounts calls', async () => {
  const candidateMints = Array.from(
    { length: 105 },
    (_, i) => syntheticPubkey(200 + i),
  )
  const targetMint = candidateMints[104]
  const batchSizes: number[] = []
  const batchIds: string[] = []

  const verifySgt = createHeliusSgtVerifier({
    rpcUrl: 'https://mainnet.helius-rpc.example.invalid',
    sgtCollectionMint: SGT_COLLECTION_MINT,
    sgtGroupAuthority: SGT_GROUP_AUTHORITY,
    fetch: (_input, init) => {
      const parsed = JSON.parse(String(init?.body))
      if (parsed.method === 'getTokenAccountsByOwner') {
        return Promise.resolve(
          new Response(
            JSON.stringify({
              jsonrpc: '2.0',
              id: parsed.id,
              result: {
                value: candidateMints.map((mint) =>
                  tokenAccountEntry({ mint })
                ),
              },
            }),
            { status: 200 },
          ),
        )
      }
      if (parsed.method === 'getMultipleAccounts') {
        const batch = parsed.params[0] as string[]
        batchSizes.push(batch.length)
        batchIds.push(parsed.id)
        const value = batch.map((mint) =>
          mint === targetMint
            ? mintAccountValue(validSgtMintBase64(targetMint))
            : mintAccountValue(
              validSgtMintBase64(mint, { group: OTHER_GROUP }),
            )
        )
        return Promise.resolve(
          new Response(
            JSON.stringify({
              jsonrpc: '2.0',
              id: parsed.id,
              result: { value },
            }),
            { status: 200 },
          ),
        )
      }
      throw new Error(`Unexpected RPC method: ${parsed.method}`)
    },
  })

  const mint = await verifySgt(WALLET)
  assert(mint === targetMint, 'Must find SGT in second batch')
  assert(
    batchSizes.length === 2 && batchSizes[0] === 100 && batchSizes[1] === 5,
    'Must batch up to 100 mints per getMultipleAccounts call',
  )
  assert(
    batchIds[0] === 'azcade-sgt-mints-0' &&
      batchIds[1] === 'azcade-sgt-mints-1',
  )
})

Deno.test('verifySgt returns null for ineligible token accounts and invalid Token-2022 mints', async () => {
  const cases: Array<{
    name: string
    tokenAccounts: unknown[]
    mintAccounts?: unknown[]
    expectMintCall?: boolean
  }> = [
    {
      name: 'empty token accounts',
      tokenAccounts: [],
      expectMintCall: false,
    },
    {
      name: 'zero-balance token account',
      tokenAccounts: [tokenAccountEntry({ mint: SGT_MINT, amount: '0' })],
      expectMintCall: false,
    },
    {
      name: 'wrong token account owner',
      tokenAccounts: [
        tokenAccountEntry({ mint: SGT_MINT, owner: OTHER_WALLET }),
      ],
      expectMintCall: false,
    },
    {
      name: 'legacy SPL token program owner',
      tokenAccounts: [
        tokenAccountEntry({
          mint: SGT_MINT,
          programOwner: LEGACY_SPL_PROGRAM,
        }),
      ],
      expectMintCall: false,
    },
    {
      name: 'canonical type22 pointer alone is not membership',
      tokenAccounts: [tokenAccountEntry({ mint: SGT_MINT })],
      mintAccounts: [mintAccountValue(buildToken2022MintBase64({
        mintAuthority: SGT_GROUP_AUTHORITY,
        extensions: [{
          type: 22,
          data: buildMetadataPointerData(SGT_GROUP_AUTHORITY, SGT_MINT),
        }],
      }))],
    },
    {
      name: 'legacy type22 membership-shaped bytes are not membership',
      tokenAccounts: [tokenAccountEntry({ mint: SGT_MINT })],
      mintAccounts: [mintAccountValue(buildToken2022MintBase64({
        mintAuthority: SGT_GROUP_AUTHORITY,
        extensions: [{
          type: 22,
          data: buildTokenGroupMemberData(SGT_MINT, SGT_COLLECTION_MINT),
        }],
      }))],
    },
    {
      name: 'wrong TokenGroupMember group pubkey',
      tokenAccounts: [tokenAccountEntry({ mint: SGT_MINT })],
      mintAccounts: [
        mintAccountValue(validSgtMintBase64(SGT_MINT, { group: OTHER_GROUP })),
      ],
    },
    {
      name: 'mismatched TokenGroupMember mint != candidateMint',
      tokenAccounts: [tokenAccountEntry({ mint: SGT_MINT })],
      mintAccounts: [
        mintAccountValue(validSgtMintBase64(syntheticPubkey(77))),
      ],
    },
    {
      name: 'non-Mint AccountType (Account = 2)',
      tokenAccounts: [tokenAccountEntry({ mint: SGT_MINT })],
      mintAccounts: [
        mintAccountValue(validSgtMintBase64(SGT_MINT, { accountType: 2 })),
      ],
    },
    {
      name: 'uninitialized mint (isInitialized = 0)',
      tokenAccounts: [tokenAccountEntry({ mint: SGT_MINT })],
      mintAccounts: [
        mintAccountValue(validSgtMintBase64(SGT_MINT, { isInitialized: 0 })),
      ],
    },
    {
      name: 'wrong sgtGroupAuthority on both mintAuthority and MetadataPointer',
      tokenAccounts: [tokenAccountEntry({ mint: SGT_MINT })],
      mintAccounts: [
        mintAccountValue(
          validSgtMintBase64(SGT_MINT, {
            mintAuthority: OTHER_AUTHORITY,
            metadataAuthority: OTHER_AUTHORITY,
          }),
        ),
      ],
    },
    {
      name: 'null mint account',
      tokenAccounts: [tokenAccountEntry({ mint: SGT_MINT })],
      mintAccounts: [null],
    },
    {
      name: 'truncated TLV extension past buffer end',
      tokenAccounts: [tokenAccountEntry({ mint: SGT_MINT })],
      mintAccounts: [
        mintAccountValue(
          buildToken2022MintBase64({
            mintAuthority: SGT_GROUP_AUTHORITY,
            extensions: [
              {
                type: 23,
                data: buildTokenGroupMemberData(
                  SGT_MINT,
                  SGT_COLLECTION_MINT,
                ),
                declaredLength: 500,
              },
            ],
          }),
        ),
      ],
    },
  ]

  for (const testCase of cases) {
    let calledGetMultipleAccounts = false
    const verifySgt = createHeliusSgtVerifier({
      rpcUrl: 'https://mainnet.helius-rpc.example.invalid',
      sgtCollectionMint: SGT_COLLECTION_MINT,
      sgtGroupAuthority: SGT_GROUP_AUTHORITY,
      fetch: (_input, init) => {
        const parsed = JSON.parse(String(init?.body))
        if (parsed.method === 'getTokenAccountsByOwner') {
          return Promise.resolve(
            new Response(
              JSON.stringify({
                jsonrpc: '2.0',
                id: parsed.id,
                result: { value: testCase.tokenAccounts },
              }),
              { status: 200 },
            ),
          )
        }
        calledGetMultipleAccounts = true
        return Promise.resolve(
          new Response(
            JSON.stringify({
              jsonrpc: '2.0',
              id: parsed.id,
              result: { value: testCase.mintAccounts ?? [] },
            }),
            { status: 200 },
          ),
        )
      },
    })

    const mint = await verifySgt(WALLET)
    assert(mint === null, `Expected null for case: ${testCase.name}`)
    if (testCase.expectMintCall === false) {
      assert(
        !calledGetMultipleAccounts,
        `Should not call getMultipleAccounts for case: ${testCase.name}`,
      )
    }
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
          JSON.stringify({
            jsonrpc: '2.0',
            id: '1',
            result: { value: 'not-an-array' },
          }),
          { status: 200 },
        ),
      ),
    // Malformed getMultipleAccounts response (length mismatch)
    (_input, init) => {
      const parsed = JSON.parse(String(init?.body))
      if (parsed.method === 'getTokenAccountsByOwner') {
        return Promise.resolve(
          new Response(
            JSON.stringify({
              jsonrpc: '2.0',
              id: parsed.id,
              result: { value: [tokenAccountEntry({ mint: SGT_MINT })] },
            }),
            { status: 200 },
          ),
        )
      }
      return Promise.resolve(
        new Response(
          JSON.stringify({
            jsonrpc: '2.0',
            id: parsed.id,
            result: { value: [] },
          }),
          { status: 200 },
        ),
      )
    },
    // Malformed getMultipleAccounts account.data encoding
    (_input, init) => {
      const parsed = JSON.parse(String(init?.body))
      if (parsed.method === 'getTokenAccountsByOwner') {
        return Promise.resolve(
          new Response(
            JSON.stringify({
              jsonrpc: '2.0',
              id: parsed.id,
              result: { value: [tokenAccountEntry({ mint: SGT_MINT })] },
            }),
            { status: 200 },
          ),
        )
      }
      return Promise.resolve(
        new Response(
          JSON.stringify({
            jsonrpc: '2.0',
            id: parsed.id,
            result: {
              value: [{
                owner: TOKEN_2022_PROGRAM_ID,
                data: ['!!!not-base64!!!', 'base64'],
              }],
            },
          }),
          { status: 200 },
        ),
      )
    },
  ]

  for (const fetcher of brokenFetchers) {
    const verifySgt = createHeliusSgtVerifier({
      rpcUrl: 'https://mainnet.helius-rpc.example.invalid',
      sgtCollectionMint: SGT_COLLECTION_MINT,
      fetch: fetcher,
    })
    await assertThrows(
      () => verifySgt(WALLET),
      'Upstream error must throw so core.ts maps it to INTERNAL 500',
    )
  }
})
