import { afterEach, describe, expect, it } from 'vitest'
import { createClient, getClient, parseClientConfig, setClient } from './client'
import { createMockClient } from './mock/mock-client'

describe('parseClientConfig', () => {
  it('defaults to the mock in normal mode', () => {
    expect(parseClientConfig({})).toEqual({ source: 'mock', mockMode: 'normal' })
  })

  it('reads the mode', () => {
    expect(parseClientConfig({ dataSource: 'mock', mockMode: 'slow' })).toEqual({ source: 'mock', mockMode: 'slow' })
  })

  it('throws on unknown values', () => {
    expect(() => parseClientConfig({ dataSource: 'live' })).toThrow('EXPO_PUBLIC_DATA_SOURCE')
    expect(() => parseClientConfig({ mockMode: 'fast' })).toThrow('EXPO_PUBLIC_MOCK_MODE')
  })
})

describe('createClient', () => {
  afterEach(() => setClient(undefined))

  it('refuses the API source until it exists', () => {
    expect(() => createClient({ source: 'api', mockMode: 'normal' })).toThrow('not built yet')
  })

  it('getClient returns one shared client that tests can swap', () => {
    expect(getClient()).toBe(getClient())
    const swapped = createMockClient({ latencyMs: 0 })
    setClient(swapped)
    expect(getClient()).toBe(swapped)
  })
})
