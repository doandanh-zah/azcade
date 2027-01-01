import { cleanup, render } from '@testing-library/react-native'
import { DevSettings } from 'react-native'
import { afterEach, beforeEach, expect, it, type MockInstance, vi } from 'vitest'

vi.mock('expo-router', () => ({ Redirect: () => null }))
vi.mock('@/features/onboarding/use-onboarding', () => ({ useOnboarding: () => ({ record: null }) }))
vi.mock('@react-native-clipboard/clipboard', () => ({ default: {} }))

const TITLES = ['Copy SDK test code', 'Show AZC summary']
let addMenuItem: MockInstance<typeof DevSettings.addMenuItem>

beforeEach(() => {
  vi.resetModules()
  addMenuItem = vi.spyOn(DevSettings, 'addMenuItem').mockImplementation(() => undefined)
})
afterEach(async () => {
  await cleanup()
  vi.unstubAllEnvs()
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

const qaTitles = () => addMenuItem.mock.calls.map(([title]) => title).filter((title) => TITLES.includes(title))

async function openEntry() {
  const { default: Entry } = await import('@/app/index')
  const screen = await render(<Entry />)
  await import('./register-sdk-round-tool')
  await new Promise((resolve) => setTimeout(resolve, 0))
  return screen
}

it('registers both entries once, also after the entry route mounts again', async () => {
  vi.stubGlobal('__DEV__', true)
  vi.stubEnv('EXPO_PUBLIC_INTERNAL_QA', '1')
  const first = await openEntry()
  expect(qaTitles()).toEqual(TITLES)
  await first.unmount()
  await openEntry()
  expect(qaTitles()).toEqual(TITLES)
})

it.each([
  ['a release build', false, '1'],
  ['a dev build without the flag', true, undefined],
  ['a dev build with another flag value', true, 'true'],
])('registers nothing in %s', async (_name, dev, flag) => {
  vi.stubGlobal('__DEV__', dev)
  vi.stubEnv('EXPO_PUBLIC_INTERNAL_QA', flag)
  await openEntry()
  const { registerSdkRoundTool } = await import('./register-sdk-round-tool')
  registerSdkRoundTool()
  expect(qaTitles()).toEqual([])
})
