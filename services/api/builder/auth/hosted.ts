/** Explicit acceptance profile for this one non-production project. */
export const AZCADE_DEV_URL = 'https://tcqqicjicarycfwxbpks.supabase.co'
type Read = (name: string) => string | undefined
const encoder = new TextEncoder()
/** Strengthen only the known provider hint; all other shapes reach strict validation. */
function verifiedProviderConnection(value: string | undefined) {
  if (value === undefined) return value
  try {
    const url = new URL(value)
    if (
      ['postgres:', 'postgresql:'].includes(url.protocol) &&
      url.hostname === 'db.tcqqicjicarycfwxbpks.supabase.co' &&
      url.username === 'postgres' &&
      url.search === '?sslmode=prefer' &&
      !url.href.includes('#')
    ) {
      url.search = '?sslmode=verify-full'
      return url.href
    }
  } catch {
    // Preserve invalid input for the adapter's sanitized, fail-closed diagnostics.
  }
  return value
}
function privateRoot(value: unknown, legacy: boolean): value is string {
  if (typeof value !== 'string' || encoder.encode(value).length < 32) {
    return false
  }
  if (!legacy) return /^sb_secret_[A-Za-z0-9_-]{24,}$/.test(value)
  const parts = value.split('.')
  if (
    parts.length !== 3 ||
    !parts.every((part) => /^[A-Za-z0-9_-]+$/.test(part)) ||
    parts[2].length < 32
  ) return false
  try {
    const payload = JSON.parse(
      atob(parts[1].replaceAll('-', '+').replaceAll('_', '/')),
    )
    return payload?.role === 'service_role'
  } catch {
    return false
  }
}

export async function createHostedReader(read: Read): Promise<Read> {
  const mode = read('AZCADE_ENV')
  const cluster = read('SOLANA_CLUSTER')
  if (
    read('SUPABASE_URL') !== AZCADE_DEV_URL ||
    (mode !== undefined && mode !== 'dev') ||
    (cluster !== undefined && cluster !== 'devnet')
  ) return read

  const host = new URL(AZCADE_DEV_URL).host
  const defaults = new Map<string, string | undefined>([
    ['SOLANA_CLUSTER', 'devnet'],
    ['AZCADE_ENV', 'dev'],
    ['BUILDER_AUTH_ENABLED', 'true'],
    ['BUILDER_SIWS_DOMAIN', host],
    ['BUILDER_SIWS_URI', AZCADE_DEV_URL + '/functions/v1/api/v1/dev/auth'],
    ['BUILDER_PORTAL_ORIGIN', AZCADE_DEV_URL],
  ])
  const enabled = read('BUILDER_AUTH_ENABLED') ??
    defaults.get('BUILDER_AUTH_ENABLED')
  if (enabled === 'true') {
    if (read('BUILDER_DATABASE_URL') === undefined) {
      defaults.set(
        'BUILDER_DATABASE_URL',
        verifiedProviderConnection(read('SUPABASE_DB_URL')),
      )
    }
    if (read('BUILDER_SESSION_SECRET') === undefined) {
      try {
        const keys = read('SUPABASE_SECRET_KEYS')
        // Malformed new configuration never falls back to a different key.
        const value: unknown = keys === undefined
          ? read('SUPABASE_SERVICE_ROLE_KEY')
          : JSON.parse(keys)?.default
        if (privateRoot(value, keys === undefined)) {
          const key = await crypto.subtle.importKey(
            'raw',
            encoder.encode(value),
            'HKDF',
            false,
            ['deriveBits'],
          )
          const bits = await crypto.subtle.deriveBits(
            {
              name: 'HKDF',
              hash: 'SHA-256',
              salt: encoder.encode('AZCADE hosted-dev HKDF salt v1'),
              info: encoder.encode(
                AZCADE_DEV_URL + ':builder:session:HS256:v1',
              ),
            },
            key,
            256,
          )
          defaults.set(
            'BUILDER_SESSION_SECRET',
            Array.from(
              new Uint8Array(bits),
              (byte) => byte.toString(16).padStart(2, '0'),
            ).join(''),
          )
        }
      } catch {
        // An unavailable root disables auth through the existing bootstrap.
      }
    }
  }
  return (name) => read(name) ?? defaults.get(name)
}
