/**
 * The one place screens get data from. `EXPO_PUBLIC_DATA_SOURCE` picks the implementation and
 * `EXPO_PUBLIC_MOCK_MODE` picks the mock mode (see `apps/mobile/README.md`).
 */
import { createMockClient, type MockMode } from './mock/mock-client'
import type { AzcadeClient } from './types'

export type DataSource = 'mock' | 'api'

export interface ClientConfig {
  source: DataSource
  mockMode: MockMode
}

const MOCK_MODES: readonly MockMode[] = ['normal', 'slow', 'error', 'offline']

/** Unset values fall back to the mock in normal mode. Unknown values throw, so a typo is loud. */
export function parseClientConfig(raw: { dataSource?: string; mockMode?: string }): ClientConfig {
  const source = raw.dataSource || 'mock'
  const mockMode = raw.mockMode || 'normal'
  if (source !== 'mock' && source !== 'api') {
    throw new Error(`EXPO_PUBLIC_DATA_SOURCE must be "mock" or "api", got "${source}"`)
  }
  if (!MOCK_MODES.includes(mockMode as MockMode)) {
    throw new Error(`EXPO_PUBLIC_MOCK_MODE must be one of ${MOCK_MODES.join(', ')}, got "${mockMode}"`)
  }
  return { source, mockMode: mockMode as MockMode }
}

export function createClient(config: ClientConfig): AzcadeClient {
  if (config.source === 'api') {
    // [TBD] The API and program client comes after Gate 2, once docs/API.md and docs/ONCHAIN.md follow 0007.
    throw new Error('The API client is not built yet. Use EXPO_PUBLIC_DATA_SOURCE=mock until Gate 2.')
  }
  return createMockClient({ mode: config.mockMode })
}

let client: AzcadeClient | undefined

export function getClient(): AzcadeClient {
  // Expo inlines EXPO_PUBLIC_* only for direct `process.env.NAME` reads, so keep these literal.
  client ??= createClient(
    parseClientConfig({
      dataSource: process.env.EXPO_PUBLIC_DATA_SOURCE,
      mockMode: process.env.EXPO_PUBLIC_MOCK_MODE,
    }),
  )
  return client
}

/** Tests and stories swap the client; pass undefined to go back to the env config. */
export function setClient(next: AzcadeClient | undefined): void {
  client = next
}
