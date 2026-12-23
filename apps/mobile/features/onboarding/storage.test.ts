import AsyncStorage from '@react-native-async-storage/async-storage'
import { afterEach, expect, it, vi } from 'vitest'
import {
  ONBOARDING_STORAGE_KEY,
  parseOnboardingRecord,
  readOnboarding,
  resetOnboardingForQA,
  saveOnboarding,
} from './storage'

afterEach(async () => {
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
  await AsyncStorage.clear()
})

it.each([null, '{', '{"version":2,"stage":"complete"}'])('falls back safely for unsupported records (%s)', (value) => {
  expect(parseOnboardingRecord(value)).toEqual({ version: 1, stage: 'welcome', preferences: [] })
})

it('drops invalid fields, statuses and unsupported preference IDs', () => {
  expect(
    parseOnboardingRecord(
      JSON.stringify({
        version: 1,
        stage: 'verified',
        preferences: ['puzzles', 'X', 2, 'puzzles'],
        wallet: 'do-not-load',
      }),
    ),
  ).toEqual({ version: 1, stage: 'welcome', preferences: ['puzzles'] })
})

it('persists only the versioned and non-sensitive shape across reads', async () => {
  await saveOnboarding({ version: 1, stage: 'complete', preferences: ['puzzles'] })
  expect(await readOnboarding()).toEqual({ version: 1, stage: 'complete', preferences: ['puzzles'] })
  expect(await AsyncStorage.getItem(ONBOARDING_STORAGE_KEY)).toBe(
    '{"version":1,"stage":"complete","preferences":["puzzles"]}',
  )
})

it('allows reset only in development and removes no unrelated preference', async () => {
  await saveOnboarding({ version: 1, stage: 'complete', preferences: ['puzzles'] })
  await AsyncStorage.setItem('unrelated-setting', 'keep')
  vi.stubGlobal('__DEV__', false)
  expect(await resetOnboardingForQA()).toBe(false)
  expect((await readOnboarding()).stage).toBe('complete')
  vi.stubGlobal('__DEV__', true)
  expect(await resetOnboardingForQA()).toBe(true)
  expect((await readOnboarding()).stage).toBe('welcome')
  expect(await AsyncStorage.getItem('unrelated-setting')).toBe('keep')
})

it('orders the dev reset with existing and subsequent saves', async () => {
  vi.stubGlobal('__DEV__', true)
  const before = saveOnboarding({ version: 1, stage: 'complete', preferences: ['puzzles'] })
  const resetting = resetOnboardingForQA()
  const after = saveOnboarding({ version: 1, stage: 'taste', preferences: ['tactics'] })
  await Promise.all([before, resetting, after])
  expect(await readOnboarding()).toEqual({ version: 1, stage: 'taste', preferences: ['tactics'] })
})
