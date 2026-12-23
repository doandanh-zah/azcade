import AsyncStorage from '@react-native-async-storage/async-storage'

export const ONBOARDING_STORAGE_KEY = 'azcade.onboarding'
export const preferenceIds = ['quick-runs', 'slow-cozy', 'puzzles', 'racing', 'tactics'] as const
type Preference = (typeof preferenceIds)[number]
export type OnboardingStage = 'welcome' | 'taste' | 'pass' | 'result' | 'complete'
export interface OnboardingRecord {
  version: 1
  stage: OnboardingStage
  preferences: Preference[]
}

const stages: ReadonlySet<string> = new Set<OnboardingStage>(['welcome', 'taste', 'pass', 'result', 'complete'])
const preferences: ReadonlySet<string> = new Set(preferenceIds)

function isPreference(value: unknown): value is Preference {
  return typeof value === 'string' && preferences.has(value)
}

export function sanitizePreferences(values: readonly unknown[]): Preference[] {
  return [...new Set(values.filter(isPreference))]
}

function initial(): OnboardingRecord {
  return { version: 1, stage: 'welcome', preferences: [] }
}

export function parseOnboardingRecord(value: string | null): OnboardingRecord {
  if (value === null) return initial()
  try {
    const record: unknown = JSON.parse(value)
    if (typeof record !== 'object' || record === null || !('version' in record) || record.version !== 1)
      return initial()
    const { stage, preferences: ids } = record as Partial<OnboardingRecord>
    return {
      version: 1,
      stage: typeof stage === 'string' && stages.has(stage) ? stage : 'welcome',
      preferences: Array.isArray(ids) ? sanitizePreferences(ids) : [],
    }
  } catch {
    return initial()
  }
}

export async function readOnboarding(): Promise<OnboardingRecord> {
  try {
    await pendingWrite
    return parseOnboardingRecord(await AsyncStorage.getItem(ONBOARDING_STORAGE_KEY))
  } catch {
    return initial()
  }
}

let pendingWrite = Promise.resolve()
function enqueueWrite(operation: () => Promise<void>): Promise<void> {
  const write = pendingWrite.then(operation)
  pendingWrite = write.catch(() => undefined)
  return write
}

export function saveOnboarding(record: OnboardingRecord): Promise<void> {
  const clean: OnboardingRecord = {
    version: 1,
    stage: record.stage,
    preferences: sanitizePreferences(record.preferences),
  }
  return enqueueWrite(() => AsyncStorage.setItem(ONBOARDING_STORAGE_KEY, JSON.stringify(clean)))
}

export async function resetOnboardingForQA(): Promise<boolean> {
  if (typeof __DEV__ === 'undefined' || !__DEV__) return false
  await enqueueWrite(() => AsyncStorage.removeItem(ONBOARDING_STORAGE_KEY))
  return true
}
