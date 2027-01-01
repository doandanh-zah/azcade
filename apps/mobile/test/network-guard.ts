import { Socket } from 'node:net'
import { setImmediate } from 'node:timers'
import { afterAll, afterEach, expect } from 'vitest'

/**
 * Vitest setup file: no mobile test may reach the network.
 *
 * App code often catches fetch errors, so a rejected request alone would go unnoticed. Every blocked
 * request is also recorded, and the hooks below fail the test that sent it.
 */
const blocked: string[] = []

/** Query, fragment and credentials can hold private values, so only origin and path are reported. */
function describeUrl(input: string): string {
  try {
    const url = new URL(input)
    return `${url.protocol}//${url.host}${url.pathname}`
  } catch {
    return '(not an absolute URL)'
  }
}

function block(method: string, target: string): Error {
  const test = expect.getState().currentTestName ?? '(outside a test)'
  const message = `Unmocked network request: ${method} ${target}`
  blocked.push(`${message}\n  sent during: ${test}`)
  return new Error(message)
}

/** A plain function, so `vi.restoreAllMocks` cannot undo it and `vi.unstubAllGlobals` restores it. */
export const blockedFetch: typeof fetch = async (input, init) => {
  const request = input instanceof Request ? input : undefined
  const method = (init?.method ?? request?.method ?? 'GET').toUpperCase()
  throw block(method, describeUrl(request?.url ?? String(input)))
}
globalThis.fetch = blockedFetch

/** Backstop for anything that skips the global fetch: node:http, WebSocket or a saved fetch. */
function connectTarget(args: unknown[]): string {
  const [first, second] = Array.isArray(args[0]) ? (args[0] as unknown[]) : args
  const options = typeof first === 'object' && first !== null ? (first as Record<string, unknown>) : undefined
  const host = options ? options.host : second
  const port = options ? options.port : first
  return `${typeof host === 'string' ? host : 'localhost'}:${String(port ?? '(no port)')}`
}
Socket.prototype.connect = function connect(this: Socket, ...args: unknown[]) {
  const error = block('CONNECT', connectTarget(args))
  // Like a real connection failure, the error arrives after the caller has attached its listeners.
  setImmediate(() => this.destroy(error))
  return this
} as typeof Socket.prototype.connect

/** Throws when a request was blocked since the last check, then clears the record. */
export function expectNoBlockedRequests(): void {
  const requests = blocked.splice(0)
  if (requests.length === 0) return
  throw new Error(`${requests.join('\n')}\nMock this request in the test. Mobile tests must not use the network.`)
}

// Registered first, so these run after each test file's own cleanup. afterAll also covers other hooks.
afterEach(expectNoBlockedRequests)
afterAll(expectNoBlockedRequests)
