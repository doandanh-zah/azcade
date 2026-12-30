import { Image } from '@/components/ui/lobby-image'
import { router } from 'expo-router'
import { useState } from 'react'
import { Pressable, ScrollView, StyleSheet, View } from 'react-native'
import { SafeAreaView, useSafeAreaInsets } from 'react-native-safe-area-context'
import { useSeekerWallet } from '@/components/seeker-wallet-provider'
import { Text } from '@/components/ui/text'
import { setAuthToken } from '@/features/data/auth-token'
import { colors, radius, spacing } from '@/theme'
import { classifyWalletError, completeSiwsSignIn, type SignInStep } from './sign-in'

const theme = colors.mobileLean
const profile = colors.mobileLobby
const size = spacing.mobileLobby

const actions: Record<Exclude<SignInStep, 'error'>, [string, string, string?]> = {
  idle: ['Connect wallet', 'Connect your wallet to install games.'],
  connecting: ['Approve in wallet', 'Your wallet app is open. Come back here when you approve.'],
  cancelled: ['Try again', 'No problem. Connect again when you are ready.'],
  unavailable: [
    'Try again',
    'Install a Solana wallet app that supports Mobile Wallet Adapter, then come back and try again.',
    'Install a wallet app first',
  ],
  connected: ['Confirm login', 'Your wallet shows a sign-in message. Signing it is free: no transaction, no fee.'],
  signing: ['Approve in wallet', 'Your wallet app is open with the sign-in message.'],
  checking: ['Checking your Seeker', 'This takes a few seconds.'],
  create: [
    'Continue to lobby',
    'Your Seeker Genesis Token is verified. Enter AZCADE to browse and play Seeker games.',
    'Seeker verified',
  ],
  noSeeker: [
    'Try another wallet',
    'This wallet does not hold a Seeker Genesis Token. You can still browse and install games; SGT is only needed for $AZC rewards.',
    'Seeker required',
  ],
}

export function SignIn({
  enter,
  onBrowse,
  onDismissBlockedChange,
}: {
  enter: (mode: 'create' | 'returning') => Promise<void>
  onBrowse?: () => void
  onDismissBlockedChange?: (blocked: boolean) => void
}) {
  const { bottom } = useSafeAreaInsets()
  const seekerWallet = useSeekerWallet()
  const [step, setStep] = useState<SignInStep>('idle')
  const [wallet, setWallet] = useState('')
  const [seekerVerified, setSeekerVerified] = useState(false)
  const [errorMessage, setErrorMessage] = useState('Check your connection and try again.')
  const [busy, setBusy] = useState(false)
  const browseGames = onBrowse ?? (() => router.replace('/home'))

  async function advance() {
    if (busy) return
    onDismissBlockedChange?.(true)
    setBusy(true)
    let awaitingConfirmation = false
    try {
      if (step === 'create') {
        await enter('create')
      } else if (step === 'connected') {
        setStep('checking')
        const result = await completeSiwsSignIn({
          wallet,
          signMessages: seekerWallet.signMessages,
          onSigning: () => setStep('signing'),
          onChecking: () => setStep('checking'),
        })
        if (result.status === 'authenticated') {
          setAuthToken(result.token)
          setSeekerVerified(result.player.seekerVerified)
          if (result.mode === 'returning') await enter('returning')
          else {
            awaitingConfirmation = true
            setStep('create')
          }
        } else if (result.status === 'noSeeker') {
          setAuthToken(null)
          setSeekerVerified(false)
          setStep('noSeeker')
        } else if (result.status === 'cancelled') {
          setStep('cancelled')
        } else {
          setAuthToken(null)
          setSeekerVerified(false)
          setErrorMessage(result.message)
          setStep('error')
        }
      } else {
        setAuthToken(null)
        setSeekerVerified(false)
        setWallet('')
        setStep('connecting')
        try {
          const account = await seekerWallet.connect()
          setWallet(account.address)
          setStep('connected')
        } catch (walletError) {
          const kind = classifyWalletError(walletError)
          if (kind === 'error') setErrorMessage('Could not connect to your wallet. Try again.')
          setStep(kind)
        }
      }
    } catch {
      setAuthToken(null)
      setErrorMessage('Check your connection and try again.')
      setStep('error')
    } finally {
      onDismissBlockedChange?.(awaitingConfirmation)
      setBusy(false)
    }
  }

  const [label, hint, title] =
    step === 'error'
      ? ['Try again', errorMessage, 'Could not sign in']
      : step === 'create' && !seekerVerified
        ? ['Continue to lobby', 'Signed in without SGT. SGT is only needed for $AZC rewards.', 'Wallet connected']
        : actions[step]

  const dismissBlocked = busy || step === 'create'

  return (
    <View style={styles.page} testID="wallet-sign-in">
      <View pointerEvents="none" style={styles.artwork}>
        <Image source={require('../../assets/brand/profile-sign-in-art.png')} contentFit="cover" style={styles.hero} />
        <View style={styles.fade} />
      </View>
      <SafeAreaView style={styles.safe}>
        <ScrollView
          contentContainerStyle={[styles.scroll, { paddingBottom: Math.max(0, size.profileBottom - bottom) }]}
        >
          <Image
            testID="azcade-logo"
            tintColor={theme.text}
            source={require('../../assets/brand/profile-sign-in-logo.png')}
            style={styles.logo}
            contentFit="contain"
            accessibilityLabel="AZCADE"
          />
          <Text variant="mobileLobby.profileWelcome" accessibilityRole="header">
            Welcome back
          </Text>
          {title && (
            <Text variant="ui.title" accessibilityRole={step === 'error' ? 'alert' : undefined}>
              {title}
            </Text>
          )}
          {wallet && (
            <Text variant="mono.value" color={profile.profileHint}>
              {wallet.slice(0, 4)}...{wallet.slice(-4)}
            </Text>
          )}
          <Text variant="mobileLobby.profileMeta" color={profile.profileHint} accessibilityLiveRegion="polite">
            {hint}
          </Text>
          <Pressable
            accessibilityRole="button"
            accessibilityState={{ busy, disabled: busy }}
            disabled={busy}
            style={styles.primary}
            onPress={() => void advance()}
          >
            <Text variant="ui.pill" color={theme.text}>
              {label}
            </Text>
          </Pressable>
          {(step !== 'create' || !dismissBlocked) && (
            <Pressable
              accessibilityRole="button"
              accessibilityState={{ disabled: busy }}
              disabled={busy}
              style={[styles.primary, styles.secondary]}
              onPress={browseGames}
            >
              <Text variant="ui.pill">Browse without a wallet</Text>
            </Pressable>
          )}
        </ScrollView>
      </SafeAreaView>
    </View>
  )
}

const styles = StyleSheet.create({
  page: { flex: 1, backgroundColor: theme.background },
  safe: { flex: 1 },
  artwork: { position: 'absolute', top: 0, left: 0, right: 0, height: size.profileHeroHeight },
  hero: { width: '100%', height: '100%' },
  fade: {
    ...StyleSheet.absoluteFill,
    backgroundImage: [
      {
        type: 'linear-gradient',
        direction: 'to bottom',
        colorStops: [
          { color: profile.profileBackdropClear, positions: ['35%'] },
          { color: theme.background, positions: ['96%'] },
        ],
      },
    ],
  },
  scroll: {
    flexGrow: 1,
    justifyContent: 'flex-end',
    paddingHorizontal: spacing[6],
    paddingTop: spacing[10],
    gap: spacing[5],
  },
  logo: { width: size.profileWordmarkWidth, height: size.profileWordmarkHeight },
  primary: {
    minHeight: size.profileButton,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: spacing[5],
    borderRadius: radius.full,
    backgroundColor: theme.accent,
  },
  secondary: { backgroundColor: profile.profileGuestButton },
})
