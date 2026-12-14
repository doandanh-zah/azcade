import { Redirect, type Href, useLocalSearchParams, useSitemap } from 'expo-router'
import { useSession } from '@/features/auth/session'
import { SignIn } from '@/features/auth/sign-in-screen'

export default function Entry() {
  const { signedIn, enter } = useSession()
  const { wallet } = useLocalSearchParams()
  const home = useSitemap()?.children.find((route) => route.href === '/home')
  if (signedIn) return home ? <Redirect href={home.href as Href} /> : null
  const scenario =
    __DEV__ && (wallet === 'cancelled' || wallet === 'unavailable' || wallet === 'noSeeker') ? wallet : 'normal'
  return <SignIn scenario={scenario} enter={enter} />
}
