const alphabet = '123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz'
const encoder = new TextEncoder()
const header = 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9'
const day = 86400
export class AuthError extends Error {
  constructor(readonly code: 'UNAUTHORIZED' | 'NO_SGT' | 'INTERNAL') {
    super(code)
  }
}
export interface Challenge {
  wallet: string
  message: string
  nonce: string
  issuedAt: number
  expiresAt: number
}
export interface ChallengeStore {
  /** Persist uniquely. Never overwrite an existing nonce. */
  put(challenge: Challenge): Promise<void>
  /** Read an independent snapshot without consuming it. */
  get(nonce: string): Promise<Challenge | null>
  /** Atomically compare all expected fields, delete and return, or null. */
  consume(expected: Challenge): Promise<Challenge | null>
}
export interface Session {
  wallet: string
  sgtMint: string | null
  iat: number
  exp: number
  jti: string
  iss: string
  aud: string
}
export interface AuthOptions {
  domain: string
  uri: string
  sessionSecret: string
  store: ChallengeStore
  /** Verify genuine ownership server-side for this exact proven wallet. */
  verifySgt(wallet: string): Promise<string | null>
  /** When false, wallets without an SGT still sign in with sgtMint: null. Defaults to true. */
  requireSgt?: boolean
  now?: () => number
}
function deny(): never {
  throw new AuthError('UNAUTHORIZED')
}
function decode58(value: string, size: number): Uint8Array<ArrayBuffer> {
  if (typeof value !== 'string' || value.length > 88 || !value) deny()
  let number = 0n
  for (const character of value) {
    const digit = alphabet.indexOf(character)
    if (digit < 0) deny()
    number = number * 58n + BigInt(digit)
  }
  const bytes: number[] = []
  while (number) {
    bytes.unshift(Number(number & 255n))
    number >>= 8n
  }
  bytes.unshift(...new Array(value.match(/^1*/)?.[0].length ?? 0).fill(0))
  if (bytes.length !== size) deny()
  return new Uint8Array(bytes)
}
function randomId(): string {
  return Array.from(
    crypto.getRandomValues(new Uint8Array(16)),
    (b) => b.toString(16).padStart(2, '0'),
  ).join('')
}
function base64(bytes: Uint8Array): string {
  return btoa(String.fromCharCode(...bytes)).replaceAll('+', '-').replaceAll(
    '/',
    '_',
  ).replace(/=+$/, '')
}
function unbase64(value: string): Uint8Array<ArrayBuffer> {
  if (!/^[A-Za-z0-9_-]+$/.test(value)) deny()
  let bytes: Uint8Array<ArrayBuffer>
  try {
    bytes = Uint8Array.from(
      atob(value.replaceAll('-', '+').replaceAll('_', '/')),
      (c) => c.charCodeAt(0),
    )
  } catch {
    deny()
  }
  if (base64(bytes) !== value) deny()
  return bytes
}
function message(options: AuthOptions, value: Challenge): string {
  return `${options.domain} wants you to sign in with your Solana account:\n${value.wallet}\n\nSign in to AZCADE and verify Seeker ownership.\n\nURI: ${options.uri}\nVersion: 1\nChain ID: solana:mainnet\nNonce: ${value.nonce}\nIssued At: ${
    new Date(value.issuedAt).toISOString()
  }\nExpiration Time: ${new Date(value.expiresAt).toISOString()}`
}
export async function createAuth(options: AuthOptions) {
  const uri = new URL(options.uri)
  if (
    uri.protocol !== 'https:' || uri.host !== options.domain || uri.username ||
    uri.password ||
    /[\r\n]/.test(options.uri + options.domain) ||
    encoder.encode(options.sessionSecret).length < 32
  ) {
    throw new Error('Invalid server authentication configuration')
  }
  const key = await crypto.subtle.importKey(
    'raw',
    encoder.encode(options.sessionSecret),
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign', 'verify'],
  )
  const clock = () => {
    const now = (options.now ?? Date.now)()
    if (!Number.isSafeInteger(now) || now < 0) throw new AuthError('INTERNAL')
    return now
  }
  return {
    async challenge(wallet: string) {
      decode58(wallet, 32)
      const issuedAt = clock()
      const record: Challenge = {
        wallet,
        issuedAt,
        expiresAt: issuedAt + 300000,
        nonce: randomId(),
        message: '',
      }
      record.message = message(options, record)
      await options.store.put(record)
      return {
        message: record.message,
        nonce: record.nonce,
        expiresAt: new Date(record.expiresAt).toISOString(),
      }
    },
    async verify(
      proof: { wallet: string; message: string; signature: string },
    ) {
      const publicBytes = decode58(proof.wallet, 32)
      const signature = decode58(proof.signature, 64)
      if (typeof proof.message !== 'string' || proof.message.length > 2048) {
        deny()
      }
      const nonce = proof.message.match(/^Nonce: ([a-f0-9]{32})$/m)?.[1]
      if (!nonce) deny()
      const validate = (record: Challenge | null): Challenge => {
        const now = clock()
        if (
          !record || record.nonce !== nonce || record.wallet !== proof.wallet ||
          record.message !== proof.message ||
          record.issuedAt > now || record.expiresAt <= now ||
          record.expiresAt - record.issuedAt !== 300000 ||
          message(options, record) !== proof.message
        ) deny()
        return record
      }
      const record = validate(await options.store.get(nonce))
      const walletKey = await crypto.subtle.importKey(
        'raw',
        publicBytes,
        'Ed25519',
        false,
        ['verify'],
      )
      if (
        !await crypto.subtle.verify(
          'Ed25519',
          walletKey,
          signature,
          encoder.encode(proof.message),
        )
      ) deny()
      validate(await options.store.consume(record))
      let sgtMint: string | null
      try {
        sgtMint = await options.verifySgt(proof.wallet)
      } catch {
        throw new AuthError('INTERNAL')
      }
      if (sgtMint === null) {
        if (options.requireSgt !== false) throw new AuthError('NO_SGT')
      } else {
        try {
          decode58(sgtMint, 32)
        } catch {
          throw new AuthError('INTERNAL')
        }
      }
      const iat = Math.floor(clock() / 1000)
      const session: Session = {
        wallet: proof.wallet,
        sgtMint,
        iat,
        exp: iat + day,
        jti: randomId(),
        iss: options.uri,
        aud: options.domain,
      }
      const payload = base64(encoder.encode(JSON.stringify(session)))
      const unsigned = `${header}.${payload}`
      const signed = await crypto.subtle.sign(
        'HMAC',
        key,
        encoder.encode(unsigned),
      )
      return { token: `${unsigned}.${base64(new Uint8Array(signed))}`, session }
    },
    async session(token: string): Promise<Session> {
      if (typeof token !== 'string' || token.length > 4096) deny()
      const parts = token.split('.')
      if (parts.length !== 3 || parts[0] !== header) deny()
      const [_, payload, signature] = parts
      const signatureBytes = unbase64(signature)
      if (
        signatureBytes.length !== 32 ||
        !await crypto.subtle.verify(
          'HMAC',
          key,
          signatureBytes,
          encoder.encode(`${header}.${payload}`),
        )
      ) deny()
      let value: Session
      try {
        value = JSON.parse(
          new TextDecoder('utf-8', { fatal: true }).decode(unbase64(payload)),
        )
        if (
          Object.keys(value).sort().join(',') !==
            'aud,exp,iat,iss,jti,sgtMint,wallet'
        ) deny()
        decode58(value.wallet, 32)
        if (value.sgtMint !== null) decode58(value.sgtMint, 32)
      } catch {
        deny()
      }
      const now = Math.floor(clock() / 1000)
      if (
        value.iss !== options.uri || value.aud !== options.domain ||
        !Number.isSafeInteger(value.iat) || value.iat > now ||
        !Number.isSafeInteger(value.exp) ||
        value.exp !== value.iat + day || value.exp <= now ||
        typeof value.jti !== 'string' || !/^[a-f0-9]{32}$/.test(value.jti)
      ) deny()
      return value
    },
  }
}
