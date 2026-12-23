import { useEffect, useRef, useState } from 'react'
import {
  readOnboarding,
  sanitizePreferences,
  saveOnboarding,
  type OnboardingRecord,
  type OnboardingStage,
} from './storage'

export function useOnboarding() {
  const [record, setRecord] = useState<OnboardingRecord>()
  const latest = useRef<OnboardingRecord | undefined>(undefined)

  useEffect(() => {
    let active = true
    void readOnboarding().then((value) => {
      if (!active) return
      latest.current = value
      setRecord(value)
    })
    return () => {
      active = false
    }
  }, [])

  const transition = (stage: OnboardingStage, preferences?: string[]) => {
    const previous = latest.current
    if (!previous || previous.stage === 'complete') return Promise.resolve()
    const next: OnboardingRecord = {
      ...previous,
      stage,
      preferences: preferences ? sanitizePreferences(preferences) : previous.preferences,
    }
    latest.current = next
    if (stage !== 'complete') setRecord(next)
    return saveOnboarding(next).catch(() => undefined)
  }

  return { record, transition }
}
