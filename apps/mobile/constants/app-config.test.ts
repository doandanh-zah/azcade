import { describe, expect, it } from 'vitest'
import { AppConfig } from '@/constants/app-config'

describe('AppConfig', () => {
  it('talks to devnet only and uses the production dApp identity URI', () => {
    expect(AppConfig.cluster.id).toBe('solana:devnet')
    expect(AppConfig.identity.uri).toBe('https://azcade.zahdoan.space')
  })
})
