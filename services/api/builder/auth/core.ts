const alphabet = '123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz'
const encoder = new TextEncoder()
const header = 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9'
const hour = 3600
export class AuthError extends Error {
  constructor(readonly code: 'UNAUTHORIZED' | 'INTERNAL') {
    super(code)
  }
}
export interface Challenge {
  domain: string
  uri: string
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
export interface Builder {
  id: string
  wallet: string
}
export interface StoredSession {
  id: string
  builderId: string
  tokenHash: string
  issuer: string
  audience: 'azcade-builder'
  issuedAt: number
  expiresAt: number
  revokedAt: number | null
}
export interface BuilderStore extends ChallengeStore {
  resolve(wallet: string): Promise<Builder>
  identity(id: string): Promise<Builder | null>
  save(session: StoredSession): Promise<void>
  active(
    hash: string,
    issuer: string,
    audience: 'azcade-builder',
  ): Promise<StoredSession | null>
  revoke(hash: string): Promise<void>
}
export interface Session {
  wallet: string
  sub: string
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
  store: BuilderStore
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
  return `${options.domain} wants you to sign in with your Solana account:\n${value.wallet}\n\nSign in to AZCADE Builder.\n\nURI: ${options.uri}\nVersion: 1\nChain ID: solana:devnet\nNonce: ${value.nonce}\nIssued At: ${
    new Date(value.issuedAt).toISOString()
  }\nExpiration Time: ${new Date(value.expiresAt).toISOString()}`
}
export async function createBuilderAuth(options: AuthOptions) {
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
  const readToken = async (token: string): Promise<Session> => {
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
          'aud,exp,iat,iss,jti,sub,wallet'
      ) deny()
      decode58(value.wallet, 32)
      if (!validId(value.sub)) deny()
    } catch {
      deny()
    }
    const now = Math.floor(clock() / 1000)
    if (
      value.iss !== options.uri || value.aud !== 'azcade-builder' ||
      !Number.isSafeInteger(value.iat) || value.iat < 0 || value.iat > now ||
      !Number.isSafeInteger(value.exp) ||
      value.exp !== value.iat + hour || value.exp <= now ||
      typeof value.jti !== 'string' || !validId(value.jti)
    ) deny()
    return value
  }
  return {
    async challenge(wallet: string) {
      decode58(wallet, 32)
      const issuedAt = clock()
      const record: Challenge = {
        wallet,
        domain: options.domain,
        uri: options.uri,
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
          record.domain !== options.domain || record.uri !== options.uri ||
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
      const builder = await options.store.resolve(proof.wallet)
      if (!validId(builder.id) || builder.wallet !== proof.wallet) {
        throw new AuthError('INTERNAL')
      }
      const iat = Math.floor(clock() / 1000)
      const session: Session = {
        wallet: proof.wallet,
        sub: builder.id,
        iat,
        exp: iat + hour,
        jti: crypto.randomUUID(),
        iss: options.uri,
        aud: 'azcade-builder',
      }
      const payload = base64(encoder.encode(JSON.stringify(session)))
      const unsigned = `${header}.${payload}`
      const signed = await crypto.subtle.sign(
        'HMAC',
        key,
        encoder.encode(unsigned),
      )
      const token = `${unsigned}.${base64(new Uint8Array(signed))}`
      await options.store.save({
        id: session.jti,
        builderId: builder.id,
        tokenHash: await digest(token),
        issuer: session.iss,
        audience: 'azcade-builder',
        issuedAt: iat * 1000,
        expiresAt: session.exp * 1000,
        revokedAt: null,
      })
      return {
        token,
        expiresAt: new Date(session.exp * 1000).toISOString(),
        builder,
      }
    },
    async logout(token: string) {
      await readToken(token)
      await options.store.revoke(await digest(token))
      return { revoked: true as const }
    },
    async session(token: string): Promise<Session> {
      const value = await readToken(token)
      const saved = await options.store.active(
        await digest(token),
        options.uri,
        'azcade-builder',
      )
      const builder = await options.store.identity(value.sub)
      if (
        !saved || saved.id !== value.jti || saved.builderId !== value.sub ||
        saved.tokenHash !== await digest(token) || saved.issuer !== value.iss ||
        saved.audience !== value.aud ||
        saved.issuedAt !== value.iat * 1000 ||
        saved.expiresAt !== value.exp * 1000 || saved.revokedAt !== null ||
        !builder || builder.id !== value.sub || builder.wallet !== value.wallet
      ) deny()
      return value
    },
  }
}

function validId(value: unknown): value is string {
  return typeof value === 'string' &&
    /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/
      .test(value)
}
async function digest(token: string): Promise<string> {
  return Array.from(
    new Uint8Array(
      await crypto.subtle.digest('SHA-256', encoder.encode(token)),
    ),
    (b) => b.toString(16).padStart(2, '0'),
  ).join('')
}
