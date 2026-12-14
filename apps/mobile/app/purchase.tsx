import { useQuery, useQueryClient } from '@tanstack/react-query'
import { router, useLocalSearchParams, usePreventRemove } from 'expo-router'
import { useMemo, useState } from 'react'
import { View } from 'react-native'
import { Button, ButtonPair } from '@/components/ui/button'
import { MockBadge, StatusChip } from '@/components/ui/chip'
import { Text } from '@/components/ui/text'
import { getClient } from '@/features/data/client'
import { type PurchaseState, TBD } from '@/features/data/types'
import { checkout, displayAmount, review } from '@/features/profile/purchase'
import { Page, Feedback, styles } from '@/features/profile/shared'

export default function Purchase() {
  const { slug } = useLocalSearchParams<{ slug: string }>()
  const client = getClient()
  const cache = useQueryClient()
  const [result, setResult] = useState<PurchaseState>()
  const approving = !!result && 'step' in result && result.step === 'approving'
  usePreventRemove(approving)
  const { data, error, refetch, isFetching } = useQuery({
    queryKey: ['quote', slug],
    queryFn: async () => ({ game: await client.getGame(slug), quote: await client.quotePurchase(slug) }),
    retry: false,
    gcTime: 0,
    refetchOnWindowFocus: false,
    refetchOnReconnect: false,
  })
  const approve = useMemo(() => data && checkout(client, data.quote), [data, client])
  function update(state: PurchaseState) {
    if ('status' in state && state.status === 'success')
      void cache.invalidateQueries({ predicate: (q) => q.queryKey[0] !== 'quote' && q.queryKey[0] !== 'device-games' })
    setResult(state)
  }
  const retry = () => {
    setResult(undefined)
    void refetch()
  }
  if (!data || error || isFetching)
    return (
      <Page title="Purchase" sheet>
        <Feedback error={error} retry={retry} />
      </Page>
    )
  const state = result ?? review(data.quote)
  const { price, balance } = data.quote
  const cost = displayAmount(price.amount, price.currency)
  const available =
    'status' in state && state.status === 'insufficientBalance'
      ? displayAmount(state.have, state.currency)
      : displayAmount(price.currency === 'SOL' ? balance.solLamports : balance.usdc, price.currency)
  const title =
    'step' in state
      ? state.step === 'review'
        ? 'Review purchase'
        : 'Approve in wallet'
      : state.status === 'success'
        ? 'Purchase complete'
        : state.status === 'failed'
          ? 'Payment failed'
          : 'Not enough balance'
  return (
    <Page title={title} sheet locked={approving}>
      <View style={styles.row}>
        <MockBadge />
        <Text variant="ui.title">{data.game.name}</Text>
      </View>
      {'status' in state && state.status === 'success' ? (
        <View style={{ alignItems: 'flex-end' }}>
          <Button label="Done" onPress={router.back} />
        </View>
      ) : (
        <>
          <View style={styles.card}>
            {[
              ['Price', cost],
              ['Network fee', TBD],
              ['Balance', available],
              ['Total', cost],
            ].map(([label, value]) => (
              <View key={label} style={styles.row}>
                <Text style={styles.page} variant="ui.body">
                  {label}
                </Text>
                <Text variant="mono.value">{value}</Text>
              </View>
            ))}
          </View>
          <Text variant="ui.caption">Mock total excludes network fees. No funds move.</Text>
          {'step' in state ? (
            <ButtonPair
              primary={{ label: 'Approve', loading: state.step === 'approving', onPress: () => void approve?.(update) }}
              secondary={{ label: 'Cancel', disabled: state.step === 'approving', onPress: router.back }}
            />
          ) : (
            <>
              <StatusChip kind="error" label={title} />
              <View style={{ alignItems: 'flex-end' }}>
                <Button label="Try again" onPress={retry} />
              </View>
            </>
          )}
        </>
      )}
    </Page>
  )
}
