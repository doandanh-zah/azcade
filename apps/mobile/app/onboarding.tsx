import { useQuery } from '@tanstack/react-query'
import { Redirect, router } from 'expo-router'
import { useRef, useState } from 'react'
import { Modal, View } from 'react-native'
import { useSession } from '@/features/auth/session'
import { SignIn } from '@/features/auth/sign-in-screen'
import { getAuthSessionId } from '@/features/data/auth-token'
import { getClient } from '@/features/data/client'
import { gamePreferences } from '@/features/onboarding/choices'
import { OnboardingScreen } from '@/features/onboarding/screen'
import { useOnboarding } from '@/features/onboarding/use-onboarding'

export default function Onboarding() {
  const { signedIn, enter } = useSession()
  const { record, transition } = useOnboarding()
  const [signIn, setSignIn] = useState(false)
  const dismissBlocked = useRef(false)
  const isCompleting = useRef(false)
  const [completionFailed, setCompletionFailed] = useState(false)
  const checkProfile = signedIn && record !== undefined && ['pass', 'result'].includes(record.stage)
  const player = useQuery({
    queryKey: ['onboarding-player', getAuthSessionId()],
    enabled: checkProfile,
    retry: false,
    staleTime: 0,
    queryFn: getClient().getPlayer,
  })
  const openLobby = () => router.replace('/home')
  const complete = async () => {
    if (isCompleting.current) return
    isCompleting.current = true
    setCompletionFailed(false)
    if (await transition('complete')) openLobby()
    else setCompletionFailed(true)
    isCompleting.current = false
  }
  const connect = () => setSignIn(true)
  const openTaste = () => void transition('taste')
  const close = () => {
    if (!dismissBlocked.current) setSignIn(false)
  }

  if (!record) return null
  if (record.stage === 'complete') return <Redirect href="/home" />
  if (checkProfile) {
    if (!player.data || player.isFetching || player.isError) {
      return <OnboardingScreen screen={{ kind: 'profileUnavailable', checking: player.isFetching, enter: openLobby }} />
    }
    return (
      <OnboardingScreen
        completionFailed={completionFailed}
        screen={{
          kind: player.data.seekerVerified ? 'verified' : 'guest',
          address: player.data.wallet,
          enter: () => void complete(),
        }}
      />
    )
  }

  return (
    <View style={{ flex: 1 }}>
      {record.stage === 'welcome' ? (
        <OnboardingScreen screen={{ kind: 'welcome', start: openTaste, signIn: openTaste }} />
      ) : record.stage === 'taste' ? (
        <OnboardingScreen
          screen={{
            kind: 'taste',
            taste: {
              choices: gamePreferences,
              selected: record.preferences,
              onSelectionChange: (ids) => void transition('taste', ids),
              continueWith: (ids) => void transition('pass', ids),
              skip: () => void transition('pass'),
            },
          }}
        />
      ) : (
        <OnboardingScreen
          completionFailed={completionFailed}
          screen={{ kind: 'pass', connect, guest: () => void complete() }}
        />
      )}
      {signIn && !signedIn && (
        <Modal visible animationType="slide" onRequestClose={close}>
          <SignIn
            enter={async (mode) => {
              await enter(mode, { deferDeviceConsent: true })
              await transition('result')
              setSignIn(false)
            }}
            onBrowse={() => {
              setSignIn(false)
              void complete()
            }}
            onDismissBlockedChange={(blocked) => {
              dismissBlocked.current = blocked
            }}
          />
        </Modal>
      )}
    </View>
  )
}
