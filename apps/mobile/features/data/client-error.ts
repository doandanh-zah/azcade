import type { ClientErrorCode } from './types'

/** Safe diagnostics of an HTTP response. Never holds a body, a header value other than the request ID, or a URL. */
export interface HttpFailure {
  status: number
  requestId: string | null
}

const REQUEST_ID_HEADERS = ['sb-request-id', 'x-request-id'] as const
const UUID_PATTERN = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i

/** Only a UUID is accepted as a request ID, so no other header content can reach a message. */
export function toHttpFailure(response: Response): HttpFailure {
  const requestId = REQUEST_ID_HEADERS.map((name) => response.headers.get(name)).find(
    (value) => value && UUID_PATTERN.test(value),
  )
  return { status: response.status, requestId: requestId ?? null }
}

/** Every client rejects with this, so screens can switch on `code` for error states. */
export class ClientError extends Error {
  readonly code: ClientErrorCode
  /** Set only when the API answered. */
  readonly http?: HttpFailure

  constructor(code: ClientErrorCode, message: string, http?: HttpFailure) {
    super(message)
    this.name = 'ClientError'
    this.code = code
    if (http) this.http = http
  }
}

export function isClientError(error: unknown): error is ClientError {
  return error instanceof ClientError
}
