const alphabet = '123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz'

export const TOKEN_2022_PROGRAM_ID =
  'TokenzQdBNbLqP5VEhdkAS6EPFLC1PHnBqCXEpPxuEb'

const DEFAULT_TIMEOUT_MS = 10_000
const DEFAULT_PAGE_LIMIT = 100
const MAX_PAGE_LIMIT = 1000
const MAX_ACCOUNTS_BATCH = 100

const MINT_ACCOUNT_TYPE_OFFSET = 165
const MINT_TLV_START_OFFSET = 166
const ACCOUNT_TYPE_MINT = 1
const EXTENSION_UNINITIALIZED = 0
const EXTENSION_METADATA_POINTER = 18
// SPL Token-2022 ExtensionType: 22 is GroupMemberPointer, 23 is membership.
const EXTENSION_TOKEN_GROUP_MEMBER = 23
const METADATA_POINTER_MIN_LEN = 64
const TOKEN_GROUP_MEMBER_MIN_LEN = 72

export interface HeliusSgtConfig {
  rpcUrl: string
  sgtCollectionMint: string
  sgtGroupAuthority?: string
  fetch?: typeof fetch
  timeoutMs?: number
  pageLimit?: number
}

function decodeSolanaPublicKey(value: unknown): Uint8Array | null {
  if (typeof value !== 'string' || value.length < 32 || value.length > 44) {
    return null
  }
  let decoded = 0n
  for (const character of value) {
    const digit = alphabet.indexOf(character)
    if (digit === -1) return null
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
  if (leadingZeros + tail.length !== 32) {
    return null
  }
  const bytes = new Uint8Array(32)
  for (let i = 0; i < tail.length; i += 1) {
    bytes[31 - i] = tail[i]
  }
  return bytes
}

function isSolanaPublicKey(value: unknown): value is string {
  return decodeSolanaPublicKey(value) !== null
}

function bytesEqual(left: Uint8Array, right: Uint8Array): boolean {
  if (left.length !== right.length) return false
  for (let i = 0; i < left.length; i += 1) {
    if (left[i] !== right[i]) return false
  }
  return true
}

function isAllZero(bytes: Uint8Array): boolean {
  for (const byte of bytes) {
    if (byte !== 0) return false
  }
  return true
}

function decodeBase64(encoded: string): Uint8Array {
  let binary: string
  try {
    binary = atob(encoded)
  } catch {
    throw new Error('Helius SGT lookup returned invalid base64 account data')
  }
  const bytes = new Uint8Array(binary.length)
  for (let i = 0; i < binary.length; i += 1) {
    bytes[i] = binary.charCodeAt(i)
  }
  return bytes
}

function validateHttpsUrl(raw: unknown): string {
  if (typeof raw !== 'string' || !raw || /[\r\n]/.test(raw)) {
    throw new Error('HELIUS_MAINNET_RPC_URL must be an HTTPS URL')
  }
  let parsed: URL
  try {
    parsed = new URL(raw)
  } catch {
    throw new Error('HELIUS_MAINNET_RPC_URL must be an HTTPS URL')
  }
  if (
    parsed.protocol !== 'https:' ||
    !parsed.hostname ||
    parsed.username ||
    parsed.password
  ) {
    throw new Error('HELIUS_MAINNET_RPC_URL must be an HTTPS URL')
  }
  return parsed.href
}

export function readHeliusSgtConfig(
  read: (name: string) => string | undefined,
): HeliusSgtConfig {
  const rpcUrl = validateHttpsUrl(read('HELIUS_MAINNET_RPC_URL')?.trim())
  const sgtCollectionMint = read('SGT_COLLECTION_MINT')?.trim()
  if (!isSolanaPublicKey(sgtCollectionMint)) {
    throw new Error('SGT_COLLECTION_MINT must be a Solana public key')
  }
  const rawAuthority = read('SGT_GROUP_AUTHORITY')?.trim()
  let sgtGroupAuthority: string | undefined
  if (rawAuthority) {
    if (!isSolanaPublicKey(rawAuthority)) {
      throw new Error('SGT_GROUP_AUTHORITY must be a Solana public key')
    }
    sgtGroupAuthority = rawAuthority
  }
  return { rpcUrl, sgtCollectionMint, sgtGroupAuthority }
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

async function rpcPost(
  rpcUrl: string,
  body: Record<string, unknown>,
  fetchImpl: typeof fetch,
  timeoutMs: number,
): Promise<unknown> {
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), timeoutMs)
  let response: Response
  try {
    response = await fetchImpl(rpcUrl, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(body),
      signal: controller.signal,
    })
  } catch {
    throw new Error('Helius SGT lookup transport failure')
  } finally {
    clearTimeout(timer)
  }

  if (response.status !== 200) {
    throw new Error(`Helius SGT lookup HTTP ${response.status}`)
  }

  let payload: unknown
  try {
    payload = await response.json()
  } catch {
    throw new Error('Helius SGT lookup returned invalid JSON')
  }

  if (
    !isRecord(payload) ||
    payload.jsonrpc !== '2.0' ||
    ('error' in payload &&
      payload.error !== undefined &&
      payload.error !== null)
  ) {
    throw new Error('Helius SGT lookup returned JSON-RPC error')
  }

  return payload.result
}

function extractCandidateMints(result: unknown, wallet: string): string[] {
  if (!isRecord(result) || !Array.isArray(result.value)) {
    throw new Error('Helius SGT lookup returned malformed token accounts')
  }

  const seen = new Set<string>()
  for (const entry of result.value) {
    if (!isRecord(entry) || !isRecord(entry.account)) {
      throw new Error(
        'Helius SGT lookup returned malformed token account entry',
      )
    }
    const account = entry.account
    if (account.owner !== TOKEN_2022_PROGRAM_ID) continue
    if (!isRecord(account.data) || !isRecord(account.data.parsed)) continue
    const parsed = account.data.parsed
    if (parsed.type !== 'account' || !isRecord(parsed.info)) continue
    const info = parsed.info
    if (info.owner !== wallet) continue
    if (!isRecord(info.tokenAmount)) continue
    const amountRaw = info.tokenAmount.amount
    if (typeof amountRaw !== 'string' || !/^\d+$/.test(amountRaw)) continue
    if (BigInt(amountRaw) <= 0n) continue
    if (!isSolanaPublicKey(info.mint)) continue
    seen.add(info.mint)
  }

  return Array.from(seen)
}

function verifyToken2022SgtMintBytes(
  bytes: Uint8Array,
  candidateMintBytes: Uint8Array,
  collectionMintBytes: Uint8Array,
  groupAuthorityBytes: Uint8Array | null,
): boolean {
  if (bytes.length <= MINT_TLV_START_OFFSET) {
    return false
  }

  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)

  const mintAuthorityOption = view.getUint32(0, true)
  let mintAuthority: Uint8Array | null
  if (mintAuthorityOption === 1) {
    mintAuthority = bytes.subarray(4, 36)
  } else if (mintAuthorityOption === 0) {
    mintAuthority = null
  } else {
    return false
  }

  const isInitialized = bytes[45]
  if (isInitialized !== 1) {
    return false
  }

  const accountType = bytes[MINT_ACCOUNT_TYPE_OFFSET]
  if (accountType !== ACCOUNT_TYPE_MINT) {
    return false
  }

  let hasValidGroupMember = false
  let metadataPointerAuthority: Uint8Array | null = null

  let offset = MINT_TLV_START_OFFSET
  while (offset + 4 <= bytes.length) {
    const extType = view.getUint16(offset, true)
    const extLen = view.getUint16(offset + 2, true)
    if (extType === EXTENSION_UNINITIALIZED) {
      break
    }
    const dataStart = offset + 4
    const dataEnd = dataStart + extLen
    if (dataEnd > bytes.length) {
      return false
    }
    const extData = bytes.subarray(dataStart, dataEnd)

    if (extType === EXTENSION_METADATA_POINTER) {
      if (extLen < METADATA_POINTER_MIN_LEN) {
        return false
      }
      const rawAuthority = extData.subarray(0, 32)
      metadataPointerAuthority = isAllZero(rawAuthority) ? null : rawAuthority
    } else if (extType === EXTENSION_TOKEN_GROUP_MEMBER) {
      if (extLen < TOKEN_GROUP_MEMBER_MIN_LEN) {
        return false
      }
      const memberMint = extData.subarray(0, 32)
      const memberGroup = extData.subarray(32, 64)
      if (
        bytesEqual(memberMint, candidateMintBytes) &&
        bytesEqual(memberGroup, collectionMintBytes)
      ) {
        hasValidGroupMember = true
      }
    }

    offset = dataEnd
  }

  if (!hasValidGroupMember) {
    return false
  }

  if (groupAuthorityBytes !== null) {
    const mintAuthorityMatches = mintAuthority !== null &&
      bytesEqual(mintAuthority, groupAuthorityBytes)
    const metadataAuthorityMatches = metadataPointerAuthority !== null &&
      bytesEqual(metadataPointerAuthority, groupAuthorityBytes)
    if (!mintAuthorityMatches && !metadataAuthorityMatches) {
      return false
    }
  }

  return true
}

/**
 * Server-side read-only Helius Mainnet Token-2022 SGT verifier per Decision 0006.
 * Queries Token-2022 token accounts via getTokenAccountsByOwner, fetches candidate
 * mint accounts via getMultipleAccounts, and verifies on-chain Token-2022 TLV
 * extensions (TokenGroupMember and optional mint/MetadataPointer authority).
 * Fails closed on any configuration, transport, HTTP, JSON-RPC, or schema error.
 * Returns the verified SGT mint address, or null only when the wallet definitively
 * holds no eligible Seeker Genesis Token.
 */
export function createHeliusSgtVerifier(
  config: HeliusSgtConfig,
): (wallet: string) => Promise<string | null> {
  const rpcUrl = validateHttpsUrl(config.rpcUrl)
  const collectionMintBytes = decodeSolanaPublicKey(config.sgtCollectionMint)
  if (collectionMintBytes === null) {
    throw new Error('SGT_COLLECTION_MINT must be a Solana public key')
  }
  let groupAuthorityBytes: Uint8Array | null = null
  if (config.sgtGroupAuthority !== undefined) {
    groupAuthorityBytes = decodeSolanaPublicKey(config.sgtGroupAuthority)
    if (groupAuthorityBytes === null) {
      throw new Error('SGT_GROUP_AUTHORITY must be a Solana public key')
    }
  }
  const timeoutMs = config.timeoutMs ?? DEFAULT_TIMEOUT_MS
  if (!Number.isSafeInteger(timeoutMs) || timeoutMs <= 0) {
    throw new Error('Invalid Helius SGT timeout')
  }
  const pageLimit = config.pageLimit ?? DEFAULT_PAGE_LIMIT
  if (
    !Number.isSafeInteger(pageLimit) ||
    pageLimit <= 0 ||
    pageLimit > MAX_PAGE_LIMIT
  ) {
    throw new Error('Invalid Helius SGT page limit')
  }
  const batchSize = Math.min(pageLimit, MAX_ACCOUNTS_BATCH)
  const fetchImpl = config.fetch ?? fetch

  return async function verifySgt(wallet: string): Promise<string | null> {
    if (!isSolanaPublicKey(wallet)) {
      throw new Error('Invalid wallet public key for SGT lookup')
    }

    const tokenAccountsResult = await rpcPost(
      rpcUrl,
      {
        jsonrpc: '2.0',
        id: 'azcade-sgt-accounts',
        method: 'getTokenAccountsByOwner',
        params: [
          wallet,
          { programId: TOKEN_2022_PROGRAM_ID },
          { encoding: 'jsonParsed', commitment: 'confirmed' },
        ],
      },
      fetchImpl,
      timeoutMs,
    )

    const candidateMints = extractCandidateMints(tokenAccountsResult, wallet)
    if (candidateMints.length === 0) {
      return null
    }

    for (
      let batchIndex = 0;
      batchIndex * batchSize < candidateMints.length;
      batchIndex += 1
    ) {
      const start = batchIndex * batchSize
      const batch = candidateMints.slice(start, start + batchSize)
      const mintsResult = await rpcPost(
        rpcUrl,
        {
          jsonrpc: '2.0',
          id: `azcade-sgt-mints-${batchIndex}`,
          method: 'getMultipleAccounts',
          params: [
            batch,
            { encoding: 'base64', commitment: 'confirmed' },
          ],
        },
        fetchImpl,
        timeoutMs,
      )

      if (
        !isRecord(mintsResult) ||
        !Array.isArray(mintsResult.value) ||
        mintsResult.value.length !== batch.length
      ) {
        throw new Error('Helius SGT lookup returned malformed mint accounts')
      }

      for (let i = 0; i < batch.length; i += 1) {
        const account = mintsResult.value[i]
        if (account === null) continue
        if (!isRecord(account)) {
          throw new Error('Helius SGT lookup returned malformed mint account')
        }
        if (account.owner !== TOKEN_2022_PROGRAM_ID) continue
        if (
          !Array.isArray(account.data) ||
          account.data.length < 2 ||
          typeof account.data[0] !== 'string' ||
          account.data[1] !== 'base64'
        ) {
          throw new Error(
            'Helius SGT lookup returned malformed mint account data',
          )
        }

        const rawBytes = decodeBase64(account.data[0])
        const candidateMint = batch[i]
        const candidateMintBytes = decodeSolanaPublicKey(candidateMint)
        if (candidateMintBytes === null) continue

        if (
          verifyToken2022SgtMintBytes(
            rawBytes,
            candidateMintBytes,
            collectionMintBytes,
            groupAuthorityBytes,
          )
        ) {
          return candidateMint
        }
      }
    }

    return null
  }
}
