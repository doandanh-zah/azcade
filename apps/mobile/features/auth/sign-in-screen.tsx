import Clipboard from '@react-native-clipboard/clipboard'
import { router } from 'expo-router'
import { useState } from 'react'
import { Image, ScrollView, StyleSheet, View } from 'react-native'
import { SafeAreaView } from 'react-native-safe-area-context'
import { useSeekerWallet } from '@/components/seeker-wallet-provider'
import { Button, IconButton } from '@/components/ui/button'
import { StatusChip } from '@/components/ui/chip'
import { Icon } from '@/components/ui/icon'
import { Text } from '@/components/ui/text'
import { setAuthToken } from '@/features/data/auth-token'
import { cardMetrics, colors, metrics, radius, spacing as s } from '@/theme'
import { classifyWalletError, completeSiwsSignIn, type SignInStep } from './sign-in'

const actions: Record<Exclude<SignInStep, 'error'>, [string, string, string?]> = {
  idle: ['Login', 'You need a Seeker with its Seeker Genesis Token. One Seeker is one player.'],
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

function Steps({ step, seekerVerified }: { step: Exclude<SignInStep, 'error'>; seekerVerified: boolean }) {
  const active = ['idle', 'connecting', 'cancelled', 'unavailable'].includes(step)
    ? 0
    : ['connected', 'signing'].includes(step)
      ? 1
      : 2
  const details = [
    active > 0
      ? 'Connected on Devnet.'
      : step === 'connecting'
        ? 'Approve AZCADE in your wallet app.'
        : step === 'cancelled'
          ? 'Wallet closed. Nothing was signed or sent.'
          : step === 'unavailable'
            ? 'No wallet app on this phone supports Mobile Wallet Adapter.'
            : 'Opens your wallet app. AZCADE never sees your keys.',
    active > 1
      ? 'Signed. No fee was charged.'
      : step === 'signing'
        ? 'Sign the message in your wallet app. It is free.'
        : 'A free message signature. No transaction, no fee.',
    step === 'create'
      ? seekerVerified
        ? 'Seeker verified. One Seeker is one player.'
        : 'Signed in without SGT. SGT is only needed for Phase 2 $AZC rewards.'
      : step === 'noSeeker'
        ? 'No Seeker Genesis Token in this wallet.'
        : step === 'checking'
          ? 'Checking this wallet for a Seeker Genesis Token.'
          : 'We check that this wallet holds a Seeker Genesis Token.',
  ]
  return (
    <View style={styles.card}>
      <Text variant="ui.eyebrow">Login in 3 steps</Text>
      {['Login', 'Confirm login', 'Verify Seeker'].map((label, index) => {
        const done = index < active || step === 'create'
        const failed = index === active && (step === 'unavailable' || step === 'noSeeker')
        const loading = index === active && ['connecting', 'signing', 'checking'].includes(step)
        const backgroundColor = done
          ? colors.status.success
          : failed
            ? colors.status.error
            : index === active && !loading
              ? colors.action.primary
              : colors.surface.raised
        return (
          <View key={label} style={styles.row}>
            <View style={[styles.badge, { backgroundColor }]}>
              {done || failed || loading ? (
                <Icon
                  name={done ? 'check' : failed ? 'alert' : 'spinner'}
                  spin={loading}
                  size={metrics.icon.lg}
                  color={loading ? colors.text.primary : colors.text.onAccent}
                />
              ) : (
                <Text variant="mono.numberMd" color={index === active ? colors.text.onAccent : colors.text.muted}>
                  {index + 1}
                </Text>
              )}
            </View>
            <View style={{ flex: 1 }}>
              <Text variant="ui.bodyStrong" color={index > active ? colors.text.muted : colors.text.primary}>
                {label}
              </Text>
              <Text variant="ui.caption" color={colors.text.muted}>
                {details[index]}
              </Text>
            </View>
          </View>
        )
      })}
    </View>
  )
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

  if (step === 'error')
    return (
      <SafeAreaView style={styles.error}>
        <View style={[styles.card, { alignItems: 'center' }]}>
          <Icon name="alert" color={colors.status.error} />
          <Text variant="ui.title" accessibilityRole="alert">
            Could not sign in
          </Text>
          <Text variant="ui.body" color={colors.text.muted}>
            {errorMessage}
          </Text>
          <Button fullWidth label="Try again" onPress={() => void advance()} />
          <Button fullWidth hierarchy="ghost" label="Browse games" onPress={browseGames} />
        </View>
      </SafeAreaView>
    )

  const [label, hint, title] =
    step === 'create' && !seekerVerified
      ? ['Continue to lobby', 'Signed in without SGT. SGT is only needed for Phase 2 $AZC rewards.', 'Wallet connected']
      : actions[step]
  return (
    <SafeAreaView style={{ flex: 1 }}>
      <ScrollView contentContainerStyle={styles.page}>
        <View style={styles.row}>
          <Image
            testID="azcade-logo"
            source={require('../../assets/images/icon.png')}
            style={styles.logo}
            resizeMode="cover"
          />
          <Text variant="wordmark">AZCADE</Text>
          <View style={{ flex: 1 }} />
          <StatusChip kind="neutral" label="Devnet" />
        </View>
        <View style={{ gap: s[3] }}>
          <Text variant="display.md">Seeker Game Hub</Text>
          <Text variant="ui.body" color={colors.text.muted}>
            Sign in with your Seeker wallet to sync your profile and future $AZC rewards.
          </Text>
        </View>
        <Steps step={step} seekerVerified={seekerVerified} />
        {!!wallet && (
          <>
            <View style={styles.row}>
              <Icon name="wallet" color={colors.text.primary} />
              <Text variant="ui.bodyStrong" style={{ flex: 1 }}>
                Wallet
              </Text>
              <Text variant="mono.value">
                {wallet.slice(0, 4)}...{wallet.slice(-4)}
              </Text>
              <IconButton
                icon="doc"
                accessibilityLabel="Copy wallet address"
                onPress={() => Clipboard.setString(wallet)}
              />
            </View>
            {step === 'create' && (
              <View style={styles.row}>
                {seekerVerified ? (
                  <StatusChip kind="success" label="Seeker verified" />
                ) : (
                  <StatusChip kind="neutral" label="Wallet connected" />
                )}
              </View>
            )}
          </>
        )}
        <View style={{ flex: 1 }} />
        <View style={{ gap: s[3] }}>
          {title && <Text variant="ui.title">{title}</Text>}
          <Text variant="ui.caption" color={colors.text.muted}>
            {hint}
          </Text>
        </View>
        <Button
          label={label}
          fullWidth
          loading={busy}
          onPress={() => void advance()}
          icon={['idle', 'cancelled', 'noSeeker'].includes(step) ? 'wallet' : undefined}
        />
        {step === 'noSeeker' && <Button fullWidth hierarchy="ghost" label="Browse games" onPress={browseGames} />}
      </ScrollView>
    </SafeAreaView>
  )
}

const styles = StyleSheet.create({
  error: { flex: 1, justifyContent: 'center', padding: s[5], paddingBottom: cardMetrics.tabItemHeight + s[10] },
  page: { flexGrow: 1, padding: s[5], paddingBottom: cardMetrics.tabItemHeight + s[10], gap: s[6] },
  row: { flexDirection: 'row', alignItems: 'center', gap: s[4] },
  card: { padding: s[5], gap: s[5], backgroundColor: colors.surface.default, borderRadius: radius.cardLarge },
  badge: { width: s[8], height: s[8], borderRadius: radius.full, alignItems: 'center', justifyContent: 'center' },
  logo: { width: s[7] + s[2], height: s[7] + s[2], borderRadius: s[3] },
})
