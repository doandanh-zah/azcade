export const SYSTEM_PROGRAM_ID = '11111111111111111111111111111111'
export const TOKEN_PROGRAM_ID = 'TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA'
export const ASSOCIATED_TOKEN_PROGRAM_ID =
  'ATokenGPvbdGVxr1b2hvZbsiqW5xWH25efTNsLJA8knL'
export const MEMO_PROGRAM_ID = 'MemoSq4gqABAXKb96qnH8TysNcWxMyWCqXgDLGmfcHr'
export const DEVNET_USDC_MINT = '4zMMC9srt5Ri5X14GAgXhaHii3GnPAEERYPJgZJDncDU'

export type PublishingTier = 'founding_0' | 'standard_15' | 'full_service_30'
export type FeeBps = 0 | 1500 | 3000
export type CheckoutCurrency = 'USDC' | 'SOL'

export const PUBLISHING_TIER_BPS: Record<PublishingTier, FeeBps> = {
  founding_0: 0,
  standard_15: 1500,
  full_service_30: 3000,
}

const BASE58_ALPHABET =
  '123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz'
const BASE58_MAP = new Map<string, number>(
  Array.from(BASE58_ALPHABET, (char, idx) => [char, idx]),
)

const ED25519_P = (1n << 255n) - 19n
// d = -121665 / 121666 mod p (RFC 8032 section 5.1)
const ED25519_D =
  37095705934669439343138083508754565189542113879843219016388785533085940283555n
const ED25519_EXP = (ED25519_P - 5n) / 8n
const PDA_MARKER = new TextEncoder().encode('ProgramDerivedAddress')
const textEncoder = new TextEncoder()
const textDecoder = new TextDecoder('utf-8', { fatal: true })

export interface TierSplit {
  devBaseUnits: bigint
  platformBaseUnits: bigint
}

export function computeTierSplit(
  totalBaseUnits: bigint,
  feeBps: FeeBps,
): TierSplit {
  if (totalBaseUnits <= 0n) {
    throw new Error('totalBaseUnits must be positive')
  }
  if (feeBps !== 0 && feeBps !== 1500 && feeBps !== 3000) {
    throw new Error('Unsupported feeBps')
  }
  const platformBaseUnits = (totalBaseUnits * BigInt(feeBps)) / 10000n
  const devBaseUnits = totalBaseUnits - platformBaseUnits
  if (devBaseUnits <= 0n) {
    throw new Error('devBaseUnits must be positive')
  }
  return { devBaseUnits, platformBaseUnits }
}

export function decodeBase58(value: string): Uint8Array {
  if (typeof value !== 'string' || value.length === 0) {
    throw new Error('Invalid base58 string')
  }
  let leadingZeros = 0
  while (leadingZeros < value.length && value[leadingZeros] === '1') {
    leadingZeros += 1
  }
  let num = 0n
  for (let i = leadingZeros; i < value.length; i += 1) {
    const digit = BASE58_MAP.get(value[i])
    if (digit === undefined) {
      throw new Error('Invalid base58 character')
    }
    num = num * 58n + BigInt(digit)
  }
  const bytes: number[] = []
  while (num > 0n) {
    bytes.push(Number(num & 0xffn))
    num >>= 8n
  }
  bytes.reverse()
  const out = new Uint8Array(leadingZeros + bytes.length)
  out.set(bytes, leadingZeros)
  return out
}

export function encodeBase58(bytes: Uint8Array): string {
  let leadingZeros = 0
  while (leadingZeros < bytes.length && bytes[leadingZeros] === 0) {
    leadingZeros += 1
  }
  let num = 0n
  for (let i = leadingZeros; i < bytes.length; i += 1) {
    num = (num << 8n) | BigInt(bytes[i])
  }
  const chars: string[] = []
  while (num > 0n) {
    const rem = Number(num % 58n)
    chars.push(BASE58_ALPHABET[rem])
    num /= 58n
  }
  chars.reverse()
  return '1'.repeat(leadingZeros) + chars.join('')
}

export function decodePublicKey(address: string): Uint8Array {
  const bytes = decodeBase58(address)
  if (bytes.length !== 32) {
    throw new Error('Invalid Solana public key length')
  }
  return bytes
}

export function isValidPublicKey(address: string): boolean {
  if (address.length < 32 || address.length > 44) return false
  try {
    return decodeBase58(address).length === 32
  } catch {
    return false
  }
}

export function isValidTxSignature(signature: string): boolean {
  if (signature.length < 64 || signature.length > 96) return false
  try {
    return decodeBase58(signature).length === 64
  } catch {
    return false
  }
}

function mod(a: bigint, p = ED25519_P): bigint {
  const r = a % p
  return r >= 0n ? r : r + p
}

function modPow(base: bigint, exp: bigint, p = ED25519_P): bigint {
  let result = 1n
  let b = mod(base, p)
  let e = exp
  while (e > 0n) {
    if ((e & 1n) === 1n) result = (result * b) % p
    b = (b * b) % p
    e >>= 1n
  }
  return result
}

export function isOnEd25519Curve(bytes: Uint8Array): boolean {
  if (bytes.length !== 32) return false
  let y = 0n
  for (let i = 31; i >= 0; i -= 1) {
    const b = i === 31 ? bytes[i] & 0x7f : bytes[i]
    y = (y << 8n) | BigInt(b)
  }
  y = mod(y)
  const y2 = (y * y) % ED25519_P
  const u = mod(y2 - 1n)
  const v = mod(ED25519_D * y2 + 1n)
  if (v === 0n) return false
  const v2 = (v * v) % ED25519_P
  const v3 = (v2 * v) % ED25519_P
  const v7 = (((v3 * v3) % ED25519_P) * v) % ED25519_P
  const uv7 = (u * v7) % ED25519_P
  const x = (((u * v3) % ED25519_P) * modPow(uv7, ED25519_EXP)) % ED25519_P
  const vx2 = (v * ((x * x) % ED25519_P)) % ED25519_P
  return vx2 === u || vx2 === mod(-u)
}

function concatBytes(parts: readonly Uint8Array[]): Uint8Array {
  let total = 0
  for (const part of parts) total += part.length
  const out = new Uint8Array(total)
  let offset = 0
  for (const part of parts) {
    out.set(part, offset)
    offset += part.length
  }
  return out
}

export async function findProgramAddress(
  seeds: readonly Uint8Array[],
  programId: string,
): Promise<[string, number]> {
  const programBytes = decodePublicKey(programId)
  for (let bump = 255; bump >= 0; bump -= 1) {
    const preimage = concatBytes([
      ...seeds,
      Uint8Array.of(bump),
      programBytes,
      PDA_MARKER,
    ])
    const digest = new Uint8Array(
      await crypto.subtle.digest('SHA-256', preimage as BufferSource),
    )
    if (!isOnEd25519Curve(digest)) {
      return [encodeBase58(digest), bump]
    }
  }
  throw new Error('Unable to find viable program address bump')
}

export async function findAssociatedTokenAddress(
  owner: string,
  mint: string,
  tokenProgramId: string = TOKEN_PROGRAM_ID,
): Promise<string> {
  const [address] = await findProgramAddress(
    [
      decodePublicKey(owner),
      decodePublicKey(tokenProgramId),
      decodePublicKey(mint),
    ],
    ASSOCIATED_TOKEN_PROGRAM_ID,
  )
  return address
}

function encodeCompactU16(value: number): Uint8Array {
  if (!Number.isInteger(value) || value < 0 || value > 0xffff) {
    throw new Error('compact-u16 out of range')
  }
  const out: number[] = []
  let rem = value
  while (true) {
    let elem = rem & 0x7f
    rem >>= 7
    if (rem === 0) {
      out.push(elem)
      break
    }
    elem |= 0x80
    out.push(elem)
  }
  return Uint8Array.from(out)
}

function encodeU32LE(value: number): Uint8Array {
  const buf = new Uint8Array(4)
  new DataView(buf.buffer).setUint32(0, value, true)
  return buf
}

function encodeU64LE(value: bigint): Uint8Array {
  if (value < 0n || value > 0xffff_ffff_ffff_ffffn) {
    throw new Error('u64 out of range')
  }
  const buf = new Uint8Array(8)
  new DataView(buf.buffer).setBigUint64(0, value, true)
  return buf
}

function encodeBase64(bytes: Uint8Array): string {
  let binary = ''
  for (let i = 0; i < bytes.length; i += 1) {
    binary += String.fromCharCode(bytes[i])
  }
  return btoa(binary)
}

interface AccountMeta {
  pubkey: string
  isSigner: boolean
  isWritable: boolean
}

interface InstructionInput {
  programId: string
  keys: readonly AccountMeta[]
  data: Uint8Array
}

function compileLegacyTransaction(
  feePayer: string,
  recentBlockhash: string,
  instructions: readonly InstructionInput[],
): Uint8Array {
  const accountMap = new Map<string, AccountMeta>()
  accountMap.set(feePayer, {
    pubkey: feePayer,
    isSigner: true,
    isWritable: true,
  })

  for (const ix of instructions) {
    for (const key of ix.keys) {
      const existing = accountMap.get(key.pubkey)
      if (existing) {
        existing.isSigner = existing.isSigner || key.isSigner
        existing.isWritable = existing.isWritable || key.isWritable
      } else {
        accountMap.set(key.pubkey, { ...key })
      }
    }
    const existingProgram = accountMap.get(ix.programId)
    if (!existingProgram) {
      accountMap.set(ix.programId, {
        pubkey: ix.programId,
        isSigner: false,
        isWritable: false,
      })
    }
  }

  const writableSigners: AccountMeta[] = []
  const readonlySigners: AccountMeta[] = []
  const writableUnsigned: AccountMeta[] = []
  const readonlyUnsigned: AccountMeta[] = []

  const feePayerMeta = accountMap.get(feePayer)!
  writableSigners.push(feePayerMeta)

  for (const meta of accountMap.values()) {
    if (meta.pubkey === feePayer) continue
    if (meta.isSigner && meta.isWritable) writableSigners.push(meta)
    else if (meta.isSigner && !meta.isWritable) readonlySigners.push(meta)
    else if (!meta.isSigner && meta.isWritable) writableUnsigned.push(meta)
    else readonlyUnsigned.push(meta)
  }

  const orderedAccounts = [
    ...writableSigners,
    ...readonlySigners,
    ...writableUnsigned,
    ...readonlyUnsigned,
  ]
  const indexByPubkey = new Map<string, number>(
    orderedAccounts.map((meta, idx) => [meta.pubkey, idx]),
  )

  const numRequiredSignatures = writableSigners.length + readonlySigners.length
  const numReadonlySignedAccounts = readonlySigners.length
  const numReadonlyUnsignedAccounts = readonlyUnsigned.length

  const header = Uint8Array.of(
    numRequiredSignatures,
    numReadonlySignedAccounts,
    numReadonlyUnsignedAccounts,
  )
  const accountKeyBytes = orderedAccounts.map((meta) =>
    decodePublicKey(meta.pubkey)
  )
  const blockhashBytes = decodePublicKey(recentBlockhash)

  const compiledInstructions: Uint8Array[] = []
  for (const ix of instructions) {
    const programIdIndex = indexByPubkey.get(ix.programId)
    if (programIdIndex === undefined) {
      throw new Error('Missing program index')
    }
    const accountIndices = Uint8Array.from(
      ix.keys.map((key) => {
        const idx = indexByPubkey.get(key.pubkey)
        if (idx === undefined) throw new Error('Missing account index')
        return idx
      }),
    )
    compiledInstructions.push(
      concatBytes([
        Uint8Array.of(programIdIndex),
        encodeCompactU16(accountIndices.length),
        accountIndices,
        encodeCompactU16(ix.data.length),
        ix.data,
      ]),
    )
  }

  const message = concatBytes([
    header,
    encodeCompactU16(orderedAccounts.length),
    ...accountKeyBytes,
    blockhashBytes,
    encodeCompactU16(compiledInstructions.length),
    ...compiledInstructions,
  ])

  const emptySignatures = new Uint8Array(64 * numRequiredSignatures)
  return concatBytes([
    encodeCompactU16(numRequiredSignatures),
    emptySignatures,
    message,
  ])
}

export interface BuildCheckoutTxInput {
  quoteId: string
  currency: CheckoutCurrency
  mint: string | null
  decimals: 6 | 9
  buyerWallet: string
  devWallet: string
  treasuryWallet: string
  devBaseUnits: bigint
  platformBaseUnits: bigint
  recentBlockhash: string
}

export interface BuiltCheckoutTransaction {
  transaction: string
  instructionsCount: number
  memo: string
  buyerAta?: string
  devAta?: string
  treasuryAta?: string
}

export function buildQuoteMemo(quoteId: string): string {
  return `azcade:quote:${quoteId}`
}

export async function buildAtomicCheckoutTransaction(
  input: BuildCheckoutTxInput,
): Promise<BuiltCheckoutTransaction> {
  if (input.devBaseUnits <= 0n || input.platformBaseUnits < 0n) {
    throw new Error('Invalid split amounts')
  }
  const memo = buildQuoteMemo(input.quoteId)
  const memoInstruction: InstructionInput = {
    programId: MEMO_PROGRAM_ID,
    keys: [
      { pubkey: input.buyerWallet, isSigner: true, isWritable: true },
    ],
    data: textEncoder.encode(memo),
  }

  const instructions: InstructionInput[] = []
  let buyerAta: string | undefined
  let devAta: string | undefined
  let treasuryAta: string | undefined

  if (input.currency === 'USDC') {
    if (!input.mint || !isValidPublicKey(input.mint)) {
      throw new Error('USDC mint is required')
    }
    buyerAta = await findAssociatedTokenAddress(input.buyerWallet, input.mint)
    devAta = await findAssociatedTokenAddress(input.devWallet, input.mint)

    // 1. Create dev ATA idempotently
    instructions.push({
      programId: ASSOCIATED_TOKEN_PROGRAM_ID,
      keys: [
        { pubkey: input.buyerWallet, isSigner: true, isWritable: true },
        { pubkey: devAta, isSigner: false, isWritable: true },
        { pubkey: input.devWallet, isSigner: false, isWritable: false },
        { pubkey: input.mint, isSigner: false, isWritable: false },
        { pubkey: SYSTEM_PROGRAM_ID, isSigner: false, isWritable: false },
        { pubkey: TOKEN_PROGRAM_ID, isSigner: false, isWritable: false },
      ],
      data: Uint8Array.of(1),
    })

    // 2. SPL Token TransferChecked to dev
    instructions.push({
      programId: TOKEN_PROGRAM_ID,
      keys: [
        { pubkey: buyerAta, isSigner: false, isWritable: true },
        { pubkey: input.mint, isSigner: false, isWritable: false },
        { pubkey: devAta, isSigner: false, isWritable: true },
        { pubkey: input.buyerWallet, isSigner: true, isWritable: true },
      ],
      data: concatBytes([
        Uint8Array.of(12),
        encodeU64LE(input.devBaseUnits),
        Uint8Array.of(input.decimals),
      ]),
    })

    // 3. Only include treasury transfer when platformBaseUnits > 0n (feeBps > 0)
    if (input.platformBaseUnits > 0n) {
      treasuryAta = await findAssociatedTokenAddress(
        input.treasuryWallet,
        input.mint,
      )
      instructions.push({
        programId: ASSOCIATED_TOKEN_PROGRAM_ID,
        keys: [
          { pubkey: input.buyerWallet, isSigner: true, isWritable: true },
          { pubkey: treasuryAta, isSigner: false, isWritable: true },
          { pubkey: input.treasuryWallet, isSigner: false, isWritable: false },
          { pubkey: input.mint, isSigner: false, isWritable: false },
          { pubkey: SYSTEM_PROGRAM_ID, isSigner: false, isWritable: false },
          { pubkey: TOKEN_PROGRAM_ID, isSigner: false, isWritable: false },
        ],
        data: Uint8Array.of(1),
      })

      instructions.push({
        programId: TOKEN_PROGRAM_ID,
        keys: [
          { pubkey: buyerAta, isSigner: false, isWritable: true },
          { pubkey: input.mint, isSigner: false, isWritable: false },
          { pubkey: treasuryAta, isSigner: false, isWritable: true },
          { pubkey: input.buyerWallet, isSigner: true, isWritable: true },
        ],
        data: concatBytes([
          Uint8Array.of(12),
          encodeU64LE(input.platformBaseUnits),
          Uint8Array.of(input.decimals),
        ]),
      })
    }

    instructions.push(memoInstruction)
  } else {
    // SOL checkout
    // 1. SystemProgram Transfer to dev
    instructions.push({
      programId: SYSTEM_PROGRAM_ID,
      keys: [
        { pubkey: input.buyerWallet, isSigner: true, isWritable: true },
        { pubkey: input.devWallet, isSigner: false, isWritable: true },
      ],
      data: concatBytes([encodeU32LE(2), encodeU64LE(input.devBaseUnits)]),
    })

    // 2. Only include treasury transfer when platformBaseUnits > 0n
    if (input.platformBaseUnits > 0n) {
      instructions.push({
        programId: SYSTEM_PROGRAM_ID,
        keys: [
          { pubkey: input.buyerWallet, isSigner: true, isWritable: true },
          { pubkey: input.treasuryWallet, isSigner: false, isWritable: true },
        ],
        data: concatBytes([
          encodeU32LE(2),
          encodeU64LE(input.platformBaseUnits),
        ]),
      })
    }

    instructions.push(memoInstruction)
  }

  const rawTx = compileLegacyTransaction(
    input.buyerWallet,
    input.recentBlockhash,
    instructions,
  )

  return {
    transaction: encodeBase64(rawTx),
    instructionsCount: instructions.length,
    memo,
    ...(buyerAta ? { buyerAta } : {}),
    ...(devAta ? { devAta } : {}),
    ...(treasuryAta ? { treasuryAta } : {}),
  }
}

export interface LatestBlockhashResult {
  blockhash: string
  lastValidBlockHeight: number
}

export async function fetchLatestBlockhash(
  rpcUrl: string,
  fetchImpl: typeof fetch = fetch,
): Promise<LatestBlockhashResult> {
  const response = await fetchImpl(rpcUrl, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      jsonrpc: '2.0',
      id: 1,
      method: 'getLatestBlockhash',
      params: [{ commitment: 'confirmed' }],
    }),
  })
  if (!response.ok) {
    throw new Error(`Solana RPC error: HTTP ${response.status}`)
  }
  const payload = (await response.json()) as {
    result?: { value?: { blockhash?: unknown; lastValidBlockHeight?: unknown } }
    error?: unknown
  }
  if (payload.error) {
    throw new Error('Solana RPC returned error for getLatestBlockhash')
  }
  const blockhash = payload.result?.value?.blockhash
  const lastValidBlockHeight = payload.result?.value?.lastValidBlockHeight
  if (
    typeof blockhash !== 'string' ||
    !isValidPublicKey(blockhash) ||
    typeof lastValidBlockHeight !== 'number' ||
    !Number.isSafeInteger(lastValidBlockHeight) ||
    lastValidBlockHeight < 0
  ) {
    throw new Error('Malformed getLatestBlockhash response')
  }
  return { blockhash, lastValidBlockHeight }
}

export interface CheckoutQuoteForVerification {
  id: string
  currency: CheckoutCurrency
  mint: string | null
  buyerWallet: string
  devWallet: string
  treasuryWallet: string
  devBaseUnits: bigint
  platformBaseUnits: bigint
}

export type ReceiptVerificationResult =
  | { ok: true; slot: number }
  | {
    ok: false
    reason:
      | 'RPC_ERROR'
      | 'TX_NOT_FOUND'
      | 'TX_FAILED'
      | 'BUYER_NOT_SIGNER'
      | 'MEMO_MISMATCH'
      | 'AMOUNT_MISMATCH'
  }

interface RpcTokenBalance {
  mint?: unknown
  owner?: unknown
  uiTokenAmount?: { amount?: unknown }
}

interface RpcInstruction {
  programId?: unknown
  program?: unknown
  parsed?: unknown
  data?: unknown
}

function sumTokenBalances(
  balances: readonly RpcTokenBalance[] | undefined,
  mint: string,
): Map<string, bigint> {
  const totals = new Map<string, bigint>()
  if (!Array.isArray(balances)) return totals
  for (const entry of balances) {
    if (entry.mint !== mint || typeof entry.owner !== 'string') continue
    const rawAmount = entry.uiTokenAmount?.amount
    if (typeof rawAmount !== 'string' || !/^\d+$/.test(rawAmount)) continue
    const current = totals.get(entry.owner) ?? 0n
    totals.set(entry.owner, current + BigInt(rawAmount))
  }
  return totals
}

function extractMemoText(ix: RpcInstruction): string | null {
  const isMemo = ix.programId === MEMO_PROGRAM_ID || ix.program === 'spl-memo'
  if (!isMemo) return null
  if (typeof ix.parsed === 'string') return ix.parsed
  if (typeof ix.data === 'string' && ix.data.length > 0) {
    try {
      return textDecoder.decode(decodeBase58(ix.data))
    } catch {
      return null
    }
  }
  return null
}

export async function verifyOnChainCheckoutReceipt(
  rpcUrl: string,
  txSignature: string,
  quote: CheckoutQuoteForVerification,
  fetchImpl: typeof fetch = fetch,
): Promise<ReceiptVerificationResult> {
  let response: Response
  try {
    response = await fetchImpl(rpcUrl, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        jsonrpc: '2.0',
        id: 1,
        method: 'getTransaction',
        params: [
          txSignature,
          {
            encoding: 'jsonParsed',
            maxSupportedTransactionVersion: 0,
            commitment: 'confirmed',
          },
        ],
      }),
    })
  } catch {
    return { ok: false, reason: 'RPC_ERROR' }
  }
  if (!response.ok) {
    return { ok: false, reason: 'RPC_ERROR' }
  }

  let body: {
    result?: {
      slot?: unknown
      meta?: {
        err?: unknown
        preBalances?: unknown
        postBalances?: unknown
        preTokenBalances?: RpcTokenBalance[]
        postTokenBalances?: RpcTokenBalance[]
      } | null
      transaction?: {
        message?: {
          accountKeys?: Array<string | { pubkey?: unknown; signer?: unknown }>
          instructions?: RpcInstruction[]
        }
      }
    } | null
    error?: unknown
  }
  try {
    body = await response.json()
  } catch {
    return { ok: false, reason: 'RPC_ERROR' }
  }
  if (body.error) {
    return { ok: false, reason: 'RPC_ERROR' }
  }
  if (body.result === null || body.result === undefined) {
    return { ok: false, reason: 'TX_NOT_FOUND' }
  }

  const { slot, meta, transaction } = body.result
  if (
    !meta ||
    meta.err !== null ||
    typeof slot !== 'number' ||
    !Number.isSafeInteger(slot) ||
    slot < 0
  ) {
    return { ok: false, reason: 'TX_FAILED' }
  }

  const accountKeys = transaction?.message?.accountKeys
  const instructions = transaction?.message?.instructions
  if (!Array.isArray(accountKeys) || !Array.isArray(instructions)) {
    return { ok: false, reason: 'RPC_ERROR' }
  }

  const buyerSigned = accountKeys.some((entry) =>
    typeof entry === 'object' &&
    entry !== null &&
    entry.pubkey === quote.buyerWallet &&
    entry.signer === true
  )
  if (!buyerSigned) {
    return { ok: false, reason: 'BUYER_NOT_SIGNER' }
  }

  const expectedMemo = buildQuoteMemo(quote.id)
  const hasMatchingMemo = instructions.some(
    (ix) => extractMemoText(ix) === expectedMemo,
  )
  if (!hasMatchingMemo) {
    return { ok: false, reason: 'MEMO_MISMATCH' }
  }

  if (quote.currency === 'USDC') {
    if (!quote.mint) return { ok: false, reason: 'AMOUNT_MISMATCH' }
    const pre = sumTokenBalances(meta.preTokenBalances, quote.mint)
    const post = sumTokenBalances(meta.postTokenBalances, quote.mint)
    const delta = (wallet: string) =>
      (post.get(wallet) ?? 0n) - (pre.get(wallet) ?? 0n)

    if (quote.devWallet === quote.treasuryWallet) {
      const expectedTotal = quote.devBaseUnits + quote.platformBaseUnits
      if (delta(quote.devWallet) < expectedTotal) {
        return { ok: false, reason: 'AMOUNT_MISMATCH' }
      }
    } else {
      if (delta(quote.devWallet) < quote.devBaseUnits) {
        return { ok: false, reason: 'AMOUNT_MISMATCH' }
      }
      if (
        quote.platformBaseUnits > 0n &&
        delta(quote.treasuryWallet) < quote.platformBaseUnits
      ) {
        return { ok: false, reason: 'AMOUNT_MISMATCH' }
      }
    }
  } else {
    const preBalances = meta.preBalances
    const postBalances = meta.postBalances
    if (
      !Array.isArray(preBalances) ||
      !Array.isArray(postBalances) ||
      preBalances.length !== postBalances.length ||
      preBalances.length < accountKeys.length
    ) {
      return { ok: false, reason: 'AMOUNT_MISMATCH' }
    }
    const keyIndex = new Map<string, number>()
    for (let i = 0; i < accountKeys.length; i += 1) {
      const entry = accountKeys[i]
      const pubkey = typeof entry === 'string'
        ? entry
        : typeof entry?.pubkey === 'string'
        ? entry.pubkey
        : null
      if (pubkey) keyIndex.set(pubkey, i)
    }
    const solDelta = (wallet: string): bigint | null => {
      const idx = keyIndex.get(wallet)
      if (idx === undefined) return null
      const preVal = preBalances[idx]
      const postVal = postBalances[idx]
      if (typeof preVal !== 'number' || typeof postVal !== 'number') {
        return null
      }
      return BigInt(postVal) - BigInt(preVal)
    }

    if (quote.devWallet === quote.treasuryWallet) {
      const expectedTotal = quote.devBaseUnits + quote.platformBaseUnits
      const d = solDelta(quote.devWallet)
      if (d === null || d < expectedTotal) {
        return { ok: false, reason: 'AMOUNT_MISMATCH' }
      }
    } else {
      const devDelta = solDelta(quote.devWallet)
      if (devDelta === null || devDelta < quote.devBaseUnits) {
        return { ok: false, reason: 'AMOUNT_MISMATCH' }
      }
      if (quote.platformBaseUnits > 0n) {
        const treasuryDelta = solDelta(quote.treasuryWallet)
        if (treasuryDelta === null || treasuryDelta < quote.platformBaseUnits) {
          return { ok: false, reason: 'AMOUNT_MISMATCH' }
        }
      }
    }
  }

  return { ok: true, slot }
}

export function buildSolscanTxUrl(
  txSignature: string,
  cluster: 'devnet' = 'devnet',
): string {
  return `https://solscan.io/tx/${txSignature}?cluster=${cluster}`
}
