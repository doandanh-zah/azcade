import type { ClientErrorCode } from './types'

/** Every client rejects with this, so screens can switch on `code` for error states. */
export class ClientError extends Error {
  readonly code: ClientErrorCode

  constructor(code: ClientErrorCode, message: string) {
    super(message)
    this.name = 'ClientError'
    this.code = code
  }
}

export function isClientError(error: unknown): error is ClientError {
  return error instanceof ClientError
}
