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
  const completionPending = useRef(false)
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

  const transition = async (stage: OnboardingStage, preferences?: string[]): Promise<boolean> => {
    const previous = latest.current
    if (!previous || previous.stage === 'complete' || completionPending.current) return false
    const next: OnboardingRecord = {
      ...previous,
      stage,
      preferences: preferences ? sanitizePreferences(preferences) : previous.preferences,
    }
    if (stage !== 'complete') {
      latest.current = next
      setRecord(next)
    } else {
      completionPending.current = true
    }

    try {
      await saveOnboarding(next)
      if (stage === 'complete') latest.current = next
      return true
    } catch {
      return false
    } finally {
      if (stage === 'complete') completionPending.current = false
    }
  }

  return { record, transition }
}
