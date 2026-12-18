/** In-memory session token for authenticated API calls. Never persisted to disk in Lean v1. */
let authToken: string | null = null

export function getAuthToken(): string | null {
  return authToken
}

export function setAuthToken(token: string | null): void {
  authToken = token && token.trim().length > 0 ? token : null
}
