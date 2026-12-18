const alphabet = '123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz'

export const TOKEN_2022_PROGRAM_ID =
  'TokenzQdBNbLqP5VEhdkAS6EPFLC1PHnBqCXEpPxuEb'

const DEFAULT_TIMEOUT_MS = 10_000
const DEFAULT_PAGE_LIMIT = 100
const MAX_PAGE_LIMIT = 1000
const MAX_PAGES = 20

export interface HeliusSgtConfig {
  rpcUrl: string
  sgtCollectionMint: string
  sgtGroupAuthority?: string
  fetch?: typeof fetch
  timeoutMs?: number
  pageLimit?: number
}

function isSolanaPublicKey(value: unknown): value is string {
  if (typeof value !== 'string' || value.length < 32 || value.length > 44) {
    return false
  }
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

interface DasAsset {
  id?: unknown
  burnt?: unknown
  ownership?: { owner?: unknown } | null
  token_info?: { token_program?: unknown } | null
  grouping?: unknown
  authorities?: unknown
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function matchesGenuineSgt(
  raw: unknown,
  wallet: string,
  collectionMint: string,
  groupAuthority?: string,
): string | null {
  if (!isRecord(raw)) return null
  const asset = raw as DasAsset
  if (!isSolanaPublicKey(asset.id)) return null
  if (asset.burnt === true) return null
  if (!isRecord(asset.ownership) || asset.ownership.owner !== wallet) {
    return null
  }
  if (
    !isRecord(asset.token_info) ||
    asset.token_info.token_program !== TOKEN_2022_PROGRAM_ID
  ) {
    return null
  }
  if (!Array.isArray(asset.grouping)) return null
  const inCollection = asset.grouping.some((entry) =>
    isRecord(entry) &&
    (entry.group_key === 'collection' || entry.group_key === 'group') &&
    entry.group_value === collectionMint
  )
  if (!inCollection) return null

  if (groupAuthority !== undefined) {
    if (!Array.isArray(asset.authorities)) return null
    const hasAuthority = asset.authorities.some((entry) =>
      isRecord(entry) && entry.address === groupAuthority
    )
    if (!hasAuthority) return null
  }

  return asset.id
}

/**
 * Server-side read-only Helius Mainnet DAS SGT verifier per Decision 0006.
 * Fails closed on any configuration, transport, HTTP, JSON-RPC, or schema error.
 * Returns the verified SGT mint address, or null only when the wallet definitively
 * holds no eligible Seeker Genesis Token.
 */
export function createHeliusSgtVerifier(
  config: HeliusSgtConfig,
): (wallet: string) => Promise<string | null> {
  const rpcUrl = validateHttpsUrl(config.rpcUrl)
  if (!isSolanaPublicKey(config.sgtCollectionMint)) {
    throw new Error('SGT_COLLECTION_MINT must be a Solana public key')
  }
  if (
    config.sgtGroupAuthority !== undefined &&
    !isSolanaPublicKey(config.sgtGroupAuthority)
  ) {
    throw new Error('SGT_GROUP_AUTHORITY must be a Solana public key')
  }
  const timeoutMs = config.timeoutMs ?? DEFAULT_TIMEOUT_MS
  if (!Number.isSafeInteger(timeoutMs) || timeoutMs <= 0) {
    throw new Error('Invalid Helius SGT timeout')
  }
  const pageLimit = config.pageLimit ?? DEFAULT_PAGE_LIMIT
  if (
    !Number.isSafeInteger(pageLimit) || pageLimit <= 0 ||
    pageLimit > MAX_PAGE_LIMIT
  ) {
    throw new Error('Invalid Helius SGT page limit')
  }
  const fetchImpl = config.fetch ?? fetch

  return async function verifySgt(wallet: string): Promise<string | null> {
    if (!isSolanaPublicKey(wallet)) {
      throw new Error('Invalid wallet public key for SGT lookup')
    }

    for (let page = 1; page <= MAX_PAGES; page++) {
      const controller = new AbortController()
      const timer = setTimeout(() => controller.abort(), timeoutMs)
      let response: Response
      try {
        response = await fetchImpl(rpcUrl, {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({
            jsonrpc: '2.0',
            id: `azcade-sgt-${page}`,
            method: 'getAssetsByOwner',
            params: {
              ownerAddress: wallet,
              page,
              limit: pageLimit,
            },
          }),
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
        'error' in payload && payload.error !== undefined &&
          payload.error !== null
      ) {
        throw new Error('Helius SGT lookup returned JSON-RPC error')
      }

      const result = payload.result
      if (!isRecord(result) || !Array.isArray(result.items)) {
        throw new Error('Helius SGT lookup returned malformed result')
      }

      for (const item of result.items) {
        const mint = matchesGenuineSgt(
          item,
          wallet,
          config.sgtCollectionMint,
          config.sgtGroupAuthority,
        )
        if (mint !== null) return mint
      }

      if (result.items.length < pageLimit) {
        return null
      }
    }

    throw new Error('Helius SGT lookup exceeded pagination limit')
  }
}
