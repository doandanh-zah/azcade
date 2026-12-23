import { useQuery } from '@tanstack/react-query'
import { router } from 'expo-router'
import { useRef, useState } from 'react'
import { Modal, View } from 'react-native'
import { useSession } from '@/features/auth/session'
import { SignIn } from '@/features/auth/sign-in-screen'
import { getClient } from '@/features/data/client'
import { OnboardingScreen } from '@/features/onboarding/screen'

export default function Onboarding() {
  const { signedIn, enter } = useSession()
  const [pass, setPass] = useState(false)
  const [signIn, setSignIn] = useState(false)
  const dismissBlocked = useRef(false)
  const player = useQuery({ queryKey: ['player'], enabled: signedIn, retry: false, queryFn: getClient().getPlayer })
  const openLobby = () => router.replace('/home')
  const connect = () => setSignIn(true)
  const close = () => {
    if (!dismissBlocked.current) setSignIn(false)
  }

  if (signedIn) {
    if (!player.data) {
      return <OnboardingScreen screen={{ kind: 'profileUnavailable', checking: player.isPending, enter: openLobby }} />
    }
    return (
      <OnboardingScreen
        screen={{
          kind: player.data.seekerVerified ? 'verified' : 'guest',
          address: player.data.wallet,
          enter: openLobby,
        }}
      />
    )
  }

  return (
    <View style={{ flex: 1 }}>
      <OnboardingScreen
        screen={
          pass
            ? { kind: 'pass', connect, guest: openLobby }
            : { kind: 'welcome', start: () => setPass(true), signIn: connect }
        }
      />
      {signIn && !signedIn && (
        <Modal visible animationType="slide" onRequestClose={close}>
          <SignIn
            enter={async (mode) => {
              await enter(mode)
              setSignIn(false)
            }}
            onBrowse={openLobby}
            onDismissBlockedChange={(blocked) => {
              dismissBlocked.current = blocked
            }}
          />
        </Modal>
      )}
    </View>
  )
}
