import { useQuery } from '@tanstack/react-query'
import { Redirect, router } from 'expo-router'
import { useRef, useState } from 'react'
import { Alert, Modal, Pressable, StyleSheet, View } from 'react-native'
import { Text } from '@/components/ui/text'
import { useSession } from '@/features/auth/session'
import { SignIn } from '@/features/auth/sign-in-screen'
import { getClient } from '@/features/data/client'
import { TBD } from '@/features/data/types'
import { ProfileScreen } from '@/features/profile/profile-screen'
import { ProfileSettings } from '@/features/profile/profile-settings'
import { colors, radius, spacing } from '@/theme'

function done() {
  if (router.canGoBack?.()) router.back()
  else router.replace('/home')
}

export default function Profile() {
  const { signedIn, enter, disconnect } = useSession()
  const [leaving, setLeaving] = useState(false)
  const dismissBlocked = useRef(false)
  const player = useQuery({ queryKey: ['player'], queryFn: getClient().getPlayer, enabled: signedIn, retry: false })
  const data = player.data
  // A failed refresh, such as an expired session, keeps the last player but no longer confirms its SGT.
  const verified = player.isError ? undefined : data?.seekerVerified
  const name =
    data?.displayName && data.displayName !== TBD ? data.displayName : data?.seekerVerified ? 'Seeker player' : 'Player'

  if (leaving) return <Redirect href="/home" />

  if (!signedIn) {
    const close = () => {
      if (!dismissBlocked.current) done()
    }
    return (
      <View style={styles.guest}>
        <Modal visible testID="profile-sign-in-modal" onRequestClose={close} animationType="slide">
          <SignIn
            enter={enter}
            onBrowse={close}
            onDismissBlockedChange={(blocked) => {
              dismissBlocked.current = blocked
            }}
          />
        </Modal>
      </View>
    )
  }

  return (
    <ProfileScreen
      name={data ? name : undefined}
      wallet={data && `${data.wallet.slice(0, 4)}…${data.wallet.slice(-4)}`}
      verified={verified}
      done={done}
    >
      {!data && (
        <Text variant="ui.body" accessibilityLiveRegion="polite">
          {player.isError ? 'Could not load your profile.' : 'Loading profile…'}
        </Text>
      )}
      <ProfileSettings accountVerified={data && verified === true} />
      <Pressable
        accessibilityRole="button"
        style={styles.disconnect}
        onPress={() =>
          Alert.alert('Disconnect wallet?', undefined, [
            { text: 'Cancel', style: 'cancel' },
            {
              text: 'Disconnect',
              style: 'destructive',
              onPress: () => {
                setLeaving(true)
                disconnect()
              },
            },
          ])
        }
      >
        <Text variant="ui.body" color={colors.mobileLobby.profileDisconnect}>
          Disconnect Wallet
        </Text>
      </Pressable>
    </ProfileScreen>
  )
}

const styles = StyleSheet.create({
  guest: { flex: 1, backgroundColor: colors.mobileLean.background },
  disconnect: {
    minHeight: spacing.touchTargetMin,
    paddingHorizontal: spacing[4],
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: radius.mobileLobby.profilePanel,
    backgroundColor: colors.mobileLean.panel,
  },
})
