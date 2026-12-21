import { useQuery } from '@tanstack/react-query'
import { router, useLocalSearchParams } from 'expo-router'
import { useState } from 'react'
import { Linking, StyleSheet, View } from 'react-native'
import { useSeekerWallet } from '@/components/seeker-wallet-provider'
import { Icon } from '@/components/ui/icon'
import { LeanAction, LeanPage, LeanPanel, lean } from '@/components/ui/lean'
import { Text } from '@/components/ui/text'
import { getAuthToken } from '@/features/data/auth-token'
import { isClientError } from '@/features/data/client-error'
import { displayAmount } from '@/features/profile/purchase'
import { colors, spacing } from '@/theme'
import {
  buildCheckoutTransaction,
  type CheckoutQuote,
  formatFeeTier,
  getCheckoutQuote,
  submitCheckoutSignature,
} from './checkout-client'
import {
  buildReturnUrl,
  type CheckoutCallbackPayload,
  decodeBase64,
  validateQuoteId,
  validateReturnUrl,
} from './checkout-validation'

function isUserCancellation(error: unknown): boolean {
  if (!(error instanceof Error)) return false
  return /cancel|declin|reject/i.test(error.message)
}

function errorMessage(error: unknown, fallback: string): string {
  if (isClientError(error)) return error.message
  if (error instanceof Error && error.message.trim().length > 0) return error.message
  return fallback
}

// Retain uncertain submissions across sheet remounts in this signed-in app session.
const pendingAttempts = new Map<string, { quote: CheckoutQuote; signature: string }>()
let nextAttempt = 0
let lastSessionToken: string | null = null
let authSession = 0

export function CheckoutScreen() {
  const params = useLocalSearchParams<{ gameSlug?: string; quoteId?: string; returnUrl?: string }>()
  const wallet = useSeekerWallet()
  const token = getAuthToken()
  if (token !== lastSessionToken) {
    lastSessionToken = token
    authSession += 1
  }
  const identity = `${wallet.account?.address ?? ''}:${authSession}`
  const routeKey = JSON.stringify([params.gameSlug, params.returnUrl, params.quoteId, identity])
  return <CheckoutAttempt key={routeKey} attemptKey={routeKey} />
}

function CheckoutAttempt({ attemptKey }: { attemptKey: string }) {
  const params = useLocalSearchParams<{
    gameSlug?: string
    quoteId?: string | string[]
    returnUrl?: string | string[]
  }>()
  const gameSlug = validateQuoteId(params.gameSlug)
  const requestedQuoteId = validateQuoteId(params.quoteId)
  const returnUrl = validateReturnUrl(params.returnUrl)
  const wallet = useSeekerWallet()
  const [approving, setApproving] = useState(false)
  const [attemptId] = useState(() => ++nextAttempt)
  const [pending, setPending] = useState(() => pendingAttempts.get(attemptKey))
  const [confirmed, setConfirmed] = useState(false)
  const submittedSignature = pending?.signature
  const [submitError, setSubmitError] = useState<string | null>(null)

  const quoteQuery = useQuery({
    queryKey: ['checkout-quote', attemptKey, attemptId],
    queryFn: () => getCheckoutQuote(gameSlug!),
    enabled: Boolean(gameSlug && returnUrl && !pending),
    initialData: pending?.quote,
    staleTime: Infinity,
    refetchOnWindowFocus: false,
    refetchOnReconnect: false,
    retry: false,
  })

  const quoteId = quoteQuery.data?.quoteId ?? requestedQuoteId

  async function returnToGame(payload: CheckoutCallbackPayload) {
    if (!returnUrl) return
    const target = buildReturnUrl(returnUrl, payload)
    try {
      await Linking.openURL(target)
    } catch {
      setSubmitError('Could not return to the game app. Please switch back manually.')
    }
  }

  async function handleCancel() {
    if (!quoteId || !returnUrl) {
      if (router.canGoBack()) router.back()
      else router.replace('/home')
      return
    }
    if (pending) {
      setSubmitError('Payment submitted. Retry confirmation before starting another payment.')
      return
    }
    await returnToGame({
      status: 'cancelled',
      quoteId,
      reason: 'User cancelled checkout',
    })
  }

  async function handleApprove() {
    const quote = quoteQuery.data
    if (!quote || !quoteId || !returnUrl || approving || confirmed) return
    if (!pending && quote.expiresAt && Date.parse(quote.expiresAt) <= Date.now()) {
      setSubmitError('Quote expired. Review the refreshed quote before approving.')
      await quoteQuery.refetch()
      return
    }
    setSubmitError(null)
    setApproving(true)
    try {
      if (typeof wallet?.signAndSendSerializedTransaction !== 'function') {
        throw new Error('Seed Vault wallet is unavailable on this device.')
      }
      if (!wallet.account) throw new Error('Connect your wallet before checkout.')
      let txSignature = submittedSignature
      if (!txSignature) {
        const payload = decodeBase64(await buildCheckoutTransaction(quoteId))
        txSignature = await wallet.signAndSendSerializedTransaction(payload)
        const submitted = { quote, signature: txSignature }
        pendingAttempts.set(attemptKey, submitted)
        setPending(submitted)
      }
      const confirmed = await submitCheckoutSignature(quoteId, txSignature)
      pendingAttempts.delete(attemptKey)
      setConfirmed(true)
      await returnToGame({
        status: 'confirmed',
        quoteId,
        txSignature: confirmed.txSignature,
      })
    } catch (error) {
      if (isUserCancellation(error)) {
        await returnToGame({
          status: 'cancelled',
          quoteId,
          reason: 'User cancelled Seed Vault approval',
        })
        return
      }
      setSubmitError(errorMessage(error, 'Could not complete Seed Vault checkout.'))
    } finally {
      setApproving(false)
    }
  }

  if (!gameSlug || !returnUrl) {
    return (
      <LeanPage title="Checkout">
        <LeanPanel>
          <View style={styles.row}>
            <Icon name="alert" color={colors.status.error} />
            <Text variant="ui.title" color={lean.text}>
              Invalid checkout link
            </Text>
          </View>
          <Text variant="ui.caption" color={lean.muted}>
            {!gameSlug
              ? 'This checkout link requires a game slug. Quote-only checkout links are not supported by this API.'
              : 'This checkout link uses an unsupported return URL. Only custom game app schemes are allowed.'}
          </Text>
          <LeanAction label="Close" onPress={() => router.replace('/home')} />
        </LeanPanel>
      </LeanPage>
    )
  }

  const quote = quoteQuery.data

  return (
    <LeanPage title="Checkout">
      {quoteQuery.isPending ? (
        <LeanPanel>
          <Text variant="ui.caption" color={lean.muted} accessibilityLiveRegion="polite">
            Loading checkout quote...
          </Text>
        </LeanPanel>
      ) : quoteQuery.isError || !quote ? (
        <LeanPanel>
          <View style={styles.row}>
            <Icon name="alert" color={colors.status.error} />
            <Text variant="ui.title" color={lean.text}>
              Checkout unavailable
            </Text>
          </View>
          <Text variant="ui.caption" color={colors.status.error} accessibilityRole="alert">
            {errorMessage(quoteQuery.error, 'Checkout is not available yet.')}
          </Text>
          <LeanAction
            label="Return to game"
            onPress={() =>
              void returnToGame({
                status: 'error',
                quoteId: quoteId ?? '',
                reason: errorMessage(quoteQuery.error, 'Checkout unavailable'),
              })
            }
          />
        </LeanPanel>
      ) : (
        <>
          <LeanPanel>
            <Text variant="ui.caption" color={lean.muted}>
              {quote.gameName}
            </Text>
            <Text variant="ui.sectionTitle" color={lean.text}>
              {quote.itemTitle}
            </Text>
            <Text variant="mono.numberLg" color={lean.text}>
              {displayAmount(quote.amount, quote.currency)}
            </Text>
          </LeanPanel>

          <LeanPanel>
            <View style={styles.rowBetween}>
              <Text variant="ui.caption" color={lean.muted}>
                Platform fee split
              </Text>
              <Text variant="ui.bodyStrong" color={lean.text}>
                {formatFeeTier(quote)}
              </Text>
            </View>
            <View style={styles.rowBetween}>
              <Text variant="ui.caption" color={lean.muted}>
                Recipient
              </Text>
              <Text variant="ui.caption" color={lean.text}>
                {quote.recipientSummary}
              </Text>
            </View>
          </LeanPanel>

          {submitError && (
            <LeanPanel>
              <Text variant="ui.caption" color={colors.status.error} accessibilityRole="alert">
                {submitError}
              </Text>
              <LeanAction
                label="Return to game"
                onPress={() =>
                  void returnToGame({
                    status: 'error',
                    quoteId: quoteId ?? '',
                    reason: submitError,
                  })
                }
              />
            </LeanPanel>
          )}

          <LeanAction
            label={
              confirmed
                ? 'Payment confirmed'
                : approving
                  ? 'Processing checkout...'
                  : submittedSignature
                    ? 'Retry confirmation'
                    : 'Approve with Seed Vault'
            }
            onPress={() => void handleApprove()}
            busy={approving}
            primary
          />
          <LeanAction label="Cancel" onPress={() => void handleCancel()} busy={approving} />
        </>
      )}
    </LeanPage>
  )
}

const styles = StyleSheet.create({
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing[2],
  },
  rowBetween: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    flexWrap: 'wrap',
    gap: spacing[2],
  },
})
