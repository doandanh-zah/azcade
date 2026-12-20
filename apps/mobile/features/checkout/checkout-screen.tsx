import { useQuery } from '@tanstack/react-query'
import { router, useLocalSearchParams } from 'expo-router'
import { useState } from 'react'
import { Linking, StyleSheet, View } from 'react-native'
import { useSeekerWallet } from '@/components/seeker-wallet-provider'
import { Icon } from '@/components/ui/icon'
import { LeanAction, LeanPage, LeanPanel, lean } from '@/components/ui/lean'
import { Text } from '@/components/ui/text'
import { isClientError } from '@/features/data/client-error'
import { displayAmount } from '@/features/profile/purchase'
import { colors, spacing } from '@/theme'
import { formatFeeTier, getCheckoutQuote, submitCheckoutSignature } from './checkout-client'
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

export function CheckoutScreen() {
  const params = useLocalSearchParams<{ quoteId?: string | string[]; returnUrl?: string | string[] }>()
  const quoteId = validateQuoteId(params.quoteId)
  const returnUrl = validateReturnUrl(params.returnUrl)
  const wallet = useSeekerWallet()
  const [approving, setApproving] = useState(false)
  const [submitError, setSubmitError] = useState<string | null>(null)

  const quoteQuery = useQuery({
    queryKey: ['checkout-quote', quoteId],
    queryFn: () => getCheckoutQuote(quoteId!),
    enabled: Boolean(quoteId && returnUrl),
    retry: false,
  })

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
    await returnToGame({
      status: 'cancelled',
      quoteId,
      reason: 'User cancelled checkout',
    })
  }

  async function handleApprove() {
    const quote = quoteQuery.data
    if (!quote || !quoteId || !returnUrl || approving) return
    setSubmitError(null)
    setApproving(true)
    try {
      if (typeof wallet?.signAndSendSerializedTransaction !== 'function') {
        throw new Error('Seed Vault wallet is unavailable on this device.')
      }
      if (!wallet.account && typeof wallet.connect === 'function') {
        await wallet.connect()
      }
      const payload = decodeBase64(quote.serializedTransaction)
      const txSignature = await wallet.signAndSendSerializedTransaction(payload)
      const confirmed = await submitCheckoutSignature(quoteId, txSignature)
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

  if (!quoteId || !returnUrl) {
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
            {!quoteId
              ? 'This checkout link has a missing or invalid quote ID.'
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
                quoteId,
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
                    quoteId,
                    reason: submitError,
                  })
                }
              />
            </LeanPanel>
          )}

          <LeanAction
            label={approving ? 'Approving in Seed Vault...' : 'Approve with Seed Vault'}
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
