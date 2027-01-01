const domain = 'azcade.fun',
  issuer = 'https://azcade.fun/admin',
  audience = 'azcade-admin'
const statement =
  'Sign in to AZCADE Admin. This does not authorize distribution.'
const encoder = new TextEncoder(),
  alphabet = '123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz'
const header = 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9'
export class AdminAuthError extends Error {
  constructor(readonly code: 'UNAUTHORIZED' | 'FORBIDDEN' | 'INTERNAL') {
    super(code)
  }
}
export interface AdminIdentity {
  id: string
  wallet: string
  roles: string[]
  capabilities: string[]
}
export interface ActiveAdmin extends AdminIdentity {
  sessionId: string
  expiresAt: string
}
export interface AdminChallenge {
  nonce: string
  wallet: string
  message: string
  issuedAt: number
}
export interface AdminStore {
  issue(challenge: AdminChallenge): Promise<void>
  consume(challenge: AdminChallenge, sessionId: string, hash: string): Promise<
    | {
      outcome: 'ok'
      sessionId: string
      expiresAt: number
      admin: AdminIdentity
    }
    | { outcome: 'invalid_proof' | 'forbidden' }
  >
  active(hash: string): Promise<ActiveAdmin | null>
  revoke(hash: string): Promise<boolean>
}
interface Claims {
  wallet: string
  jti: string
  iss: string
  aud: string
  iat: number
  exp: number
}
function deny(): never {
  throw new AdminAuthError('UNAUTHORIZED')
}
function bytes58(value: string, size: number): Uint8Array<ArrayBuffer> {
  if (typeof value !== 'string' || !value || value.length > 88) deny()
  let n = 0n
  for (const c of value) {
    const digit = alphabet.indexOf(c)
    if (digit < 0) deny()
    n = n * 58n + BigInt(digit)
  }
  const bytes: number[] = []
  while (n) {
    bytes.unshift(Number(n & 255n))
    n >>= 8n
  }
  bytes.unshift(...new Array(value.match(/^1*/)?.[0].length ?? 0).fill(0))
  if (bytes.length !== size) deny()
  return new Uint8Array(bytes)
}
function base64(bytes: Uint8Array): string {
  return btoa(String.fromCharCode(...bytes)).replaceAll('+', '-').replaceAll(
    '/',
    '_',
  ).replace(/=+$/, '')
}
function unbase64(value: string): Uint8Array<ArrayBuffer> {
  try {
    if (!/^[A-Za-z0-9_-]+$/.test(value)) deny()
    const bytes = Uint8Array.from(
      atob(value.replaceAll('-', '+').replaceAll('_', '/')),
      (c) => c.charCodeAt(0),
    )
    if (base64(bytes) !== value) deny()
    return bytes
  } catch {
    return deny()
  }
}
export async function tokenHash(token: string): Promise<string> {
  return Array.from(
    new Uint8Array(
      await crypto.subtle.digest('SHA-256', encoder.encode(token)),
    ),
    (b) => b.toString(16).padStart(2, '0'),
  ).join('')
}
function canonical(c: AdminChallenge): string {
  return `${domain} wants you to sign in with your Solana account:\n${c.wallet}\n\n${statement}\n\nURI: ${issuer}\nVersion: 1\nChain ID: solana:devnet\nNonce: ${c.nonce}\nIssued At: ${
    new Date(c.issuedAt).toISOString()
  }\nExpiration Time: ${new Date(c.issuedAt + 300000).toISOString()}`
}
const uuid = (v: unknown): v is string =>
  typeof v === 'string' &&
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/
    .test(v)
function identity(value: AdminIdentity): AdminIdentity {
  const roleCaps: Record<string, string[]> = {
    Reviewer: ['admin:read', 'artifact:download', 'audit:read', 'review:write'],
    Publisher: [
      'admin:read',
      'artifact:download',
      'audit:read',
      'distribution:write',
      'publication:write',
    ],
  }
  if (
    !value || !uuid(value.id) || !Array.isArray(value.roles) ||
    !value.roles.length || value.roles.some((r) => !Object.hasOwn(roleCaps, r))
  ) throw new AdminAuthError('INTERNAL')
  bytes58(value.wallet, 32)
  const roles = [...new Set(value.roles)].sort(),
    capabilities = [...new Set(roles.flatMap((r) => roleCaps[r]))].sort()
  if (
    JSON.stringify(roles) !== JSON.stringify(value.roles) ||
    JSON.stringify(capabilities) !== JSON.stringify(value.capabilities)
  ) throw new AdminAuthError('INTERNAL')
  return { id: value.id, wallet: value.wallet, roles, capabilities }
}
/** Inactive, explicitly injected core. No environment lookup, HTTP wiring or role provisioning. */
export async function createAdminAuth(options: {
  enabled: boolean
  environment: string
  cluster: string
  origin: string
  domain: string
  uri: string
  sessionSecret: string
  store: AdminStore
  now?: () => number
}) {
  if (
    options.enabled !== true || options.environment !== 'dev' ||
    options.cluster !== 'devnet' || options.origin !== 'https://azcade.fun' ||
    options.domain !== domain || options.uri !== issuer ||
    typeof options.sessionSecret !== 'string' ||
    encoder.encode(options.sessionSecret).length < 32 || !options.store ||
    ['issue', 'consume', 'active', 'revoke'].some((k) =>
      typeof options.store[k as keyof AdminStore] !== 'function'
    )
  ) throw new AdminAuthError('INTERNAL')
  const key = await crypto.subtle.importKey(
    'raw',
    encoder.encode(options.sessionSecret),
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign', 'verify'],
  )
  const clock = () => {
    const now = (options.now ?? Date.now)()
    if (!Number.isSafeInteger(now) || now < 0) {
      throw new AdminAuthError('INTERNAL')
    }
    return now
  }
  async function stored<T>(work: () => T | Promise<T>): Promise<T> {
    try {
      return await work()
    } catch {
      throw new AdminAuthError('INTERNAL')
    }
  }
  async function readToken(token: string): Promise<Claims> {
    if (typeof token !== 'string' || token.length > 4096) deny()
    const parts = token.split('.')
    if (parts.length !== 3 || parts[0] !== header) deny()
    const sig = unbase64(parts[2])
    if (
      sig.length !== 32 ||
      !await crypto.subtle.verify(
        'HMAC',
        key,
        sig,
        encoder.encode(`${parts[0]}.${parts[1]}`),
      )
    ) deny()
    let c: Claims
    try {
      c = JSON.parse(
        new TextDecoder('utf-8', { fatal: true }).decode(unbase64(parts[1])),
      )
      if (Object.keys(c).sort().join(',') !== 'aud,exp,iat,iss,jti,wallet') {
        deny()
      }
      bytes58(c.wallet, 32)
    } catch {
      return deny()
    }
    const now = Math.floor(clock() / 1000)
    if (
      c.iss !== issuer || c.aud !== audience || !uuid(c.jti) ||
      !Number.isSafeInteger(c.iat) || c.iat < 0 || c.iat > now ||
      !Number.isSafeInteger(c.exp) || c.exp !== c.iat + 3600 || c.exp <= now
    ) deny()
    return c
  }
  return {
    async challenge(wallet: string) {
      bytes58(wallet, 32)
      const c: AdminChallenge = {
        wallet,
        issuedAt: clock(),
        nonce: Array.from(
          crypto.getRandomValues(new Uint8Array(32)),
          (b) => b.toString(16).padStart(2, '0'),
        ).join(''),
        message: '',
      }
      c.message = canonical(c)
      await stored(() => options.store.issue(c))
      return {
        message: c.message,
        nonce: c.nonce,
        expiresAt: new Date(c.issuedAt + 300000).toISOString(),
      }
    },
    async verify(
      proof: { wallet: string; message: string; signature: string },
    ) {
      const publicBytes = bytes58(proof.wallet, 32),
        signature = bytes58(proof.signature, 64)
      if (
        typeof proof.message !== 'string' ||
        encoder.encode(proof.message).length > 2048
      ) deny()
      const nonce = proof.message.match(/^Nonce: ([a-f0-9]{64})$/m)?.[1],
        issued = proof.message.match(/^Issued At: (.+)$/m)?.[1]
      if (!nonce || !issued) deny()
      const c: AdminChallenge = {
        wallet: proof.wallet,
        message: proof.message,
        nonce,
        issuedAt: Date.parse(issued),
      }
      if (
        !Number.isSafeInteger(c.issuedAt) || c.issuedAt > clock() ||
        c.issuedAt + 300000 <= clock() || canonical(c) !== proof.message
      ) deny()
      const publicKey = await crypto.subtle.importKey(
        'raw',
        publicBytes,
        'Ed25519',
        false,
        ['verify'],
      )
      if (
        !await crypto.subtle.verify(
          'Ed25519',
          publicKey,
          signature,
          encoder.encode(c.message),
        )
      ) deny()
      const iat = Math.floor(clock() / 1000), sessionId = crypto.randomUUID()
      const claims: Claims = {
        wallet: proof.wallet,
        jti: sessionId,
        iss: issuer,
        aud: audience,
        iat,
        exp: iat + 3600,
      }
      const unsigned = `${header}.${
        base64(encoder.encode(JSON.stringify(claims)))
      }`
      const token = `${unsigned}.${
        base64(
          new Uint8Array(
            await crypto.subtle.sign('HMAC', key, encoder.encode(unsigned)),
          ),
        )
      }`
      const hash = await tokenHash(token)
      const result = await stored(() =>
        options.store.consume(c, sessionId, hash)
      )
      if (result.outcome === 'invalid_proof') deny()
      if (result.outcome === 'forbidden') throw new AdminAuthError('FORBIDDEN')
      if (
        result.outcome !== 'ok' || result.sessionId !== sessionId ||
        !Number.isSafeInteger(result.expiresAt) ||
        result.expiresAt < claims.exp * 1000
      ) throw new AdminAuthError('INTERNAL')
      const admin = await stored(() => identity(result.admin))
      if (admin.wallet !== proof.wallet) throw new AdminAuthError('INTERNAL')
      return {
        token,
        expiresAt: new Date(claims.exp * 1000).toISOString(),
        admin,
      }
    },
    async session(token: string, capability?: string): Promise<AdminIdentity> {
      const c = await readToken(token),
        hash = await tokenHash(token),
        active = await stored(() => options.store.active(hash))
      if (
        !active || active.sessionId !== c.jti || active.wallet !== c.wallet ||
        !Number.isFinite(Date.parse(active.expiresAt)) ||
        Date.parse(active.expiresAt) < c.exp * 1000
      ) deny()
      const admin = await stored(() => identity(active))
      if (capability && !admin.capabilities.includes(capability)) {
        throw new AdminAuthError('FORBIDDEN')
      }
      return admin
    },
    async logout(token: string) {
      await readToken(token)
      const hash = await tokenHash(token)
      if (!await stored(() => options.store.revoke(hash))) deny()
      return { revoked: true as const }
    },
  }
}
