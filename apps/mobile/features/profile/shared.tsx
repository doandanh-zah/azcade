import { useQuery } from '@tanstack/react-query'
import { router } from 'expo-router'
import { useState, type PropsWithChildren } from 'react'
import { Modal, ScrollView, StyleSheet, View } from 'react-native'
import { SafeAreaView } from 'react-native-safe-area-context'
import { BalanceCard } from '@/components/ui/balance-card'
import { Button, ButtonPair, IconButton } from '@/components/ui/button'
import { StatusChip } from '@/components/ui/chip'
import { LargeTitleHeader, Sheet } from '@/components/ui/chrome'
import { Icon } from '@/components/ui/icon'
import { SettingsRow } from '@/components/ui/settings-row'
import { Text } from '@/components/ui/text'
import { useSession } from '@/features/auth/session'
import { getClient } from '@/features/data/client'
import { isClientError } from '@/features/data/client-error'
import { TBD } from '@/features/data/types'
import { cardMetrics, colors, radius, spacing } from '@/theme'
import { displayAmount } from './purchase'

export const styles = StyleSheet.create({
  page: { flex: 1 },
  content: { gap: spacing[5], padding: spacing[5], paddingBottom: cardMetrics.tabItemHeight + spacing[10] },
  card: { backgroundColor: colors.surface.default, borderRadius: radius.card, padding: spacing[5], gap: spacing[3] },
  row: { flexDirection: 'row', gap: spacing[3], alignItems: 'center' },
  bottom: { flexGrow: 1, justifyContent: 'flex-end', backgroundColor: colors.scrim.modal },
})

export function Page({
  title,
  children,
  sheet,
  tabRoot = false,
  back = router.back,
  locked = false,
}: PropsWithChildren<{ title: string; sheet?: boolean; tabRoot?: boolean; locked?: boolean; back?: () => void }>) {
  const [compact, setCompact] = useState(false)
  const header = (
    <LargeTitleHeader
      title={title}
      compact={compact || locked || title === 'Open source licenses' || (sheet && title !== 'Profile')}
      trailing={
        tabRoot ? undefined : (
          <IconButton
            icon={sheet ? 'close' : 'back'}
            accessibilityLabel={sheet ? 'Close' : 'Back'}
            disabled={locked}
            onPress={back}
          />
        )
      }
    />
  )
  return (
    <SafeAreaView style={styles.page}>
      <ScrollView
        contentContainerStyle={sheet ? styles.bottom : styles.content}
        stickyHeaderIndices={sheet ? undefined : [0]}
        onScroll={(event) => setCompact(event.nativeEvent.contentOffset.y > spacing[9])}
      >
        {sheet ? (
          <Sheet>
            {header}
            {children}
          </Sheet>
        ) : (
          header
        )}
        {!sheet && children}
      </ScrollView>
    </SafeAreaView>
  )
}

export function Feedback({ error, retry }: { error: unknown; retry: () => void }) {
  const offline = isClientError(error) && error.code === 'NETWORK'
  if (!error) return <Icon name="spinner" color={colors.action.text} spin />
  return (
    <View style={styles.card}>
      <Icon name={offline ? 'offline' : 'alert'} color={colors.status.error} />
      <Text variant="ui.body" accessibilityRole="alert">
        {offline ? 'You are offline.' : 'Could not load. Try again.'}
      </Text>
      <Button label="Retry" onPress={retry} />
    </View>
  )
}

export function Wallet({ profile = false }: { profile?: boolean }) {
  const { signedIn } = useSession()
  const client = getClient()
  const player = useQuery({ queryKey: ['player'], queryFn: client.getPlayer, enabled: signedIn, retry: false })
  const balance = useQuery({ queryKey: ['wallet'], queryFn: client.getWalletBalance, enabled: signedIn, retry: false })
  if (!signedIn) return null
  const user = player.data,
    funds = balance.data
  if (!user || !funds)
    return (
      <Feedback
        error={player.error ?? balance.error}
        retry={() => {
          void player.refetch()
          void balance.refetch()
        }}
      />
    )
  return (
    <>
      {profile && (
        <View style={{ gap: spacing[2] }}>
          <View style={styles.row}>
            <Icon name="me" color={colors.action.text} size={spacing[10]} />
            <Text variant="ui.title">{user.displayName}</Text>
            {user.seekerVerified ? (
              <StatusChip kind="success" label="Seeker verified" />
            ) : (
              <StatusChip kind="neutral" label="Wallet connected" />
            )}
          </View>
          {!user.seekerVerified && (
            <Text variant="ui.caption" color={colors.text.muted}>
              SGT unverified (needed for $AZC rewards)
            </Text>
          )}
        </View>
      )}
      <BalanceCard
        address={user.wallet}
        rows={[
          {
            key: 'sol',
            name: 'SOL',
            detail: 'Solana',
            amount: displayAmount(funds.solLamports, 'SOL'),
            badge: <Icon name="wallet" color={colors.text.primary} />,
          },
          {
            key: 'usdc',
            name: 'USDC',
            detail: 'USD Coin',
            amount: displayAmount(funds.usdc, 'USDC'),
            badge: <Icon name="wallet" color={colors.text.primary} />,
          },
          {
            key: 'paint',
            name: '$AZC',
            detail: 'Seeker rewards',
            amount: String(funds.paint.amount),
            badge: <Icon name="paint" color={colors.paint.text} />,
          },
        ]}
      />
      {profile && (
        <View style={styles.card}>
          <Text variant="ui.title">AZC today</Text>
          <Text variant="mono.numberLg">
            {user.paint.earnedToday} / {user.paint.dailyCap ?? TBD}
          </Text>
        </View>
      )}
    </>
  )
}

export function Disconnect() {
  const { signedIn, disconnect } = useSession()
  const [ask, setAsk] = useState(false)
  const close = () => setAsk(false)
  if (!signedIn) return null
  return (
    <>
      <SettingsRow title="Disconnect" icon="logout" kind="destructive" onPress={() => setAsk(true)} />
      <Modal visible={ask} transparent onRequestClose={close}>
        <View style={styles.bottom}>
          <Sheet>
            <Text variant="ui.sectionTitle">Disconnect wallet?</Text>
            <ButtonPair
              primary={{
                label: 'Disconnect',
                onPress: () => {
                  close()
                  disconnect()
                },
              }}
              secondary={{ label: 'Cancel', onPress: close }}
            />
          </Sheet>
        </View>
      </Modal>
    </>
  )
}
