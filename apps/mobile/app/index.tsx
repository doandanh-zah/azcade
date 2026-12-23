import { Redirect } from 'expo-router'
import { useOnboarding } from '@/features/onboarding/use-onboarding'

export default function Entry() {
  const { record } = useOnboarding()
  if (!record) return null
  return <Redirect href={record.stage === 'complete' ? '/home' : '/onboarding'} />
}
