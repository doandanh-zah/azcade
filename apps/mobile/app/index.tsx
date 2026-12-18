import { Redirect } from 'expo-router'
import { useSession } from '@/features/auth/session'
import { SignIn } from '@/features/auth/sign-in-screen'

export default function Entry() {
  const { signedIn, enter } = useSession()
  if (signedIn) return <Redirect href="/home" />
  return <SignIn enter={enter} />
}
