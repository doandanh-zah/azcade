import { Redirect, useLocalSearchParams } from 'expo-router'
import { useSession } from '@/features/auth/session'
import { SignIn } from '@/features/auth/sign-in-screen'

export default function Entry() {
  const { signedIn, enter } = useSession()
  const { wallet } = useLocalSearchParams()
  if (signedIn) return <Redirect href="/home" />
  const scenario =
    __DEV__ && (wallet === 'cancelled' || wallet === 'unavailable' || wallet === 'noSeeker') ? wallet : 'normal'
  return <SignIn scenario={scenario} enter={enter} />
}
