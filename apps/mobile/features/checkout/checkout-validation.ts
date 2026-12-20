const QUOTE_ID_PATTERN = /^[A-Za-z0-9._-]{1,128}$/
const CUSTOM_SCHEME_PATTERN = /^[a-z][a-z0-9+.-]*:\/\//i
const BLOCKED_RETURN_SCHEMES = new Set([
  'http:',
  'https:',
  'javascript:',
  'data:',
  'file:',
  'content:',
  'blob:',
  'about:',
  'vbscript:',
])

export type CheckoutCallbackStatus = 'confirmed' | 'cancelled' | 'error'

export interface CheckoutCallbackPayload {
  status: CheckoutCallbackStatus
  quoteId: string
  txSignature?: string
  reason?: string
}

export function validateQuoteId(raw: string | string[] | undefined): string | null {
  if (typeof raw !== 'string') return null
  const value = raw.trim()
  if (!QUOTE_ID_PATTERN.test(value)) return null
  return value
}

export function validateReturnUrl(raw: string | string[] | undefined): string | null {
  if (typeof raw !== 'string') return null
  const value = raw.trim()
  if (!CUSTOM_SCHEME_PATTERN.test(value)) return null
  let parsed: URL
  try {
    parsed = new URL(value)
  } catch {
    return null
  }
  if (BLOCKED_RETURN_SCHEMES.has(parsed.protocol.toLowerCase())) return null
  return parsed.toString()
}

export function buildReturnUrl(returnUrl: string, payload: CheckoutCallbackPayload): string {
  const safeReturnUrl = validateReturnUrl(returnUrl)
  if (!safeReturnUrl) throw new Error('Unsafe checkout returnUrl.')
  const url = new URL(safeReturnUrl)
  url.searchParams.set('status', payload.status)
  url.searchParams.set('quoteId', payload.quoteId)
  if (payload.txSignature) url.searchParams.set('txSignature', payload.txSignature)
  if (payload.reason) url.searchParams.set('reason', payload.reason)
  return url.toString()
}

export function decodeBase64(encoded: string): Uint8Array {
  const trimmed = encoded.trim()
  if (!trimmed) throw new Error('Transaction payload is empty.')
  if (typeof globalThis.atob === 'function') {
    const binary = globalThis.atob(trimmed)
    const bytes = new Uint8Array(binary.length)
    for (let i = 0; i < binary.length; i += 1) {
      bytes[i] = binary.charCodeAt(i)
    }
    return bytes
  }
  if (typeof Buffer !== 'undefined') {
    return new Uint8Array(Buffer.from(trimmed, 'base64'))
  }
  throw new Error('Base64 decoder unavailable.')
}
