import Clipboard from '@react-native-clipboard/clipboard'
import { useQuery } from '@tanstack/react-query'
import { router } from 'expo-router'
import { useRef, useState } from 'react'
import { Alert, Image, Modal, View } from 'react-native'
import { SafeAreaView } from 'react-native-safe-area-context'
import { IconButton } from '@/components/ui/button'
import { Icon } from '@/components/ui/icon'
import { LeanAction, LeanPage, LeanPanel, lean } from '@/components/ui/lean'
import { Text } from '@/components/ui/text'
import { useSession } from '@/features/auth/session'
import { SignIn } from '@/features/auth/sign-in-screen'
import { getClient } from '@/features/data/client'
import { colors, radius, spacing } from '@/theme'

export default function Profile() {
  const { signedIn, enter, disconnect } = useSession()
  const [connecting, setConnecting] = useState(false)
  const [dismissBlocked, setDismissBlocked] = useState(false)
  const dismissBlockedRef = useRef(false)
  const player = useQuery({ queryKey: ['player'], queryFn: getClient().getPlayer, enabled: signedIn, retry: false })
  const wallet = player.data?.wallet
  function updateDismissBlocked(blocked: boolean) {
    dismissBlockedRef.current = blocked
    setDismissBlocked(blocked)
  }

  function close() {
    if (!dismissBlockedRef.current) setConnecting(false)
  }

  function browse() {
    if (dismissBlockedRef.current) return
    setConnecting(false)
    router.replace('/home')
  }

  return (
    <LeanPage
      title="Profile"
      trailing={
        <Image
          accessibilityLabel="AZCADE"
          source={require('../assets/images/icon.png')}
          style={{ width: spacing[6], height: spacing[6], borderRadius: radius.button }}
        />
      }
    >
      <LeanPanel>
        <Icon name="wallet" color={lean.accent} />
        <Text variant="ui.title">{signedIn ? 'Wallet connected' : 'Wallet'}</Text>
        {!signedIn ? (
          <>
            <Text variant="ui.caption" color={lean.muted}>
              Connect to sign in and check your Seeker status.
            </Text>
            <LeanAction label="Connect wallet" onPress={() => setConnecting(true)} primary />
          </>
        ) : wallet ? (
          <LeanAction
            label={wallet.slice(0, 4) + '…' + wallet.slice(-4)}
            icon="doc"
            onPress={() => Clipboard.setString(wallet)}
          />
        ) : player.isError ? (
          <>
            <Text variant="ui.caption" accessibilityRole="alert">
              Could not load your wallet profile.
            </Text>
            <LeanAction label="Try again" onPress={() => void player.refetch()} />
          </>
        ) : (
          <Text variant="ui.caption" accessibilityLiveRegion="polite">
            Loading wallet profile…
          </Text>
        )}
      </LeanPanel>
      {player.data && signedIn && (
        <LeanPanel>
          <Text variant="ui.title" color={player.data.seekerVerified ? colors.status.success : lean.text}>
            {player.data.seekerVerified ? 'Seeker verified' : 'Seeker not verified'}
          </Text>
          {!player.data.seekerVerified && (
            <Text variant="ui.caption" color={lean.muted}>
              You can keep browsing, installing and opening games.
            </Text>
          )}
        </LeanPanel>
      )}
      {signedIn && (
        <LeanAction
          label="Disconnect wallet"
          onPress={() =>
            Alert.alert('Disconnect wallet?', undefined, [
              { text: 'Cancel', style: 'cancel' },
              { text: 'Disconnect', style: 'destructive', onPress: disconnect },
            ])
          }
        />
      )}
      {connecting && !signedIn && (
        <Modal testID="wallet-sign-in" visible onRequestClose={close} animationType="slide">
          <View style={{ flex: 1, backgroundColor: lean.background }}>
            <SafeAreaView edges={['top']}>
              <IconButton icon="close" accessibilityLabel="Close" disabled={dismissBlocked} onPress={close} />
            </SafeAreaView>
            <SignIn
              enter={async (mode) => {
                await enter(mode)
                setConnecting(false)
              }}
              onBrowse={browse}
              onDismissBlockedChange={updateDismissBlocked}
            />
          </View>
        </Modal>
      )}
    </LeanPage>
  )
}
