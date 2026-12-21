/** In-memory session token for authenticated API calls. Never persisted to disk in Lean v1. */
let authToken: string | null = null
let authSessionId = 0

export function getAuthSessionId(): number {
  return authSessionId
}

export function getAuthToken(): string | null {
  return authToken
}

export function setAuthToken(token: string | null): void {
  const next = token && token.trim().length > 0 ? token : null
  if (next !== authToken) authSessionId += 1
  authToken = next
}
