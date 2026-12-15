import { describe, expect, it } from 'vitest'
import { AppConfig } from '@/constants/app-config'

describe('AppConfig', () => {
  it('talks to devnet only', () => {
    expect(AppConfig.cluster.id).toBe('solana:devnet')
  })
})
