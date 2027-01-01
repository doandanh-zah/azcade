import { Redirect } from 'expo-router'
import { useEffect } from 'react'
import { DevSettings } from 'react-native'
import { resetOnboardingForQA } from '@/features/onboarding/storage'
import { useOnboarding } from '@/features/onboarding/use-onboarding'

let qaResetRegistered = false

export default function Entry() {
  const { record } = useOnboarding()
  useEffect(() => {
    if (!__DEV__ || process.env.EXPO_PUBLIC_INTERNAL_QA !== '1' || qaResetRegistered) return
    qaResetRegistered = true
    DevSettings.addMenuItem('Reset AZCADE onboarding', () => {
      void resetOnboardingForQA()
        .then((didReset) => {
          if (didReset) DevSettings.reload()
        })
        .catch(() => undefined)
    })
  }, [])
  useEffect(() => {
    // Keep the import inside this condition: a release build drops the branch and the module with it.
    if (__DEV__ && process.env.EXPO_PUBLIC_INTERNAL_QA === '1') {
      void import('@/features/qa/register-sdk-round-tool')
        .then(({ registerSdkRoundTool }) => registerSdkRoundTool())
        .catch(() => console.warn('The internal QA tool could not load.'))
    }
  }, [])
  if (!record) return null
  return <Redirect href={record.stage === 'complete' ? '/home' : '/onboarding'} />
}
