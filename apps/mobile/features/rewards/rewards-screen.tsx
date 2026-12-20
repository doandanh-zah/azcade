import { useQuery } from '@tanstack/react-query'
import { router } from 'expo-router'
import { StyleSheet, View } from 'react-native'
import { StatusChip } from '@/components/ui/chip'
import { Icon } from '@/components/ui/icon'
import { LeanAction, LeanPage, LeanPanel, lean } from '@/components/ui/lean'
import { Text } from '@/components/ui/text'
import { useSignedIn } from '@/features/auth/session'
import { getClient } from '@/features/data/client'
import { TBD } from '@/features/data/types'
import { colors, spacing } from '@/theme'

export function RewardsScreen() {
  const signedIn = useSignedIn()
  const player = useQuery({
    queryKey: ['player'],
    queryFn: () => getClient().getPlayer(),
    enabled: signedIn,
    retry: false,
  })

  const data = signedIn ? player.data : undefined
  const azc = data ? (data.azc ?? data.paint) : undefined
  const seekerVerified = Boolean(data?.seekerVerified)
  const streakDays = data?.streakDays ?? 0

  return (
    <LeanPage title="Rewards">
      <LeanPanel>
        <View style={styles.rowBetween}>
          <Text variant="ui.title" color={lean.text}>
            Seeker status
          </Text>
          {seekerVerified ? (
            <StatusChip kind="success" label="Seeker Genesis Token Verified" />
          ) : (
            <StatusChip kind="neutral" label="SGT Unverified" />
          )}
        </View>
        {!seekerVerified && (
          <Text variant="ui.caption" color={lean.muted}>
            Seeker Genesis Token is required to claim Season 0 $AZC drops.
          </Text>
        )}
      </LeanPanel>

      <LeanPanel>
        <View style={styles.row}>
          <Icon name="paint" color={colors.paint.accent} />
          <Text variant="ui.title" color={lean.text}>
            $AZC balance
          </Text>
        </View>
        {!signedIn ? (
          <>
            <Text variant="mono.numberLg" color={lean.text}>
              0 $AZC
            </Text>
            <Text variant="ui.caption" color={lean.muted}>
              Sign in with your Seeker wallet to view your off-chain $AZC balance.
            </Text>
            <LeanAction label="Sign in" onPress={() => router.replace('/profile')} primary />
          </>
        ) : azc ? (
          <>
            <Text variant="mono.numberLg" color={lean.text}>
              {azc.balance} $AZC
            </Text>
            <View style={styles.statRow}>
              <Text variant="ui.caption" color={lean.muted}>
                Earned today: {azc.earnedToday}
              </Text>
              <Text variant="ui.caption" color={lean.muted}>
                Daily cap: {azc.dailyCap ?? TBD}
              </Text>
            </View>
          </>
        ) : player.isError ? (
          <>
            <Text variant="ui.caption" color={colors.status.error} accessibilityRole="alert">
              Could not load your $AZC balance.
            </Text>
            <LeanAction label="Try again" onPress={() => void player.refetch()} />
          </>
        ) : (
          <Text variant="ui.caption" color={lean.muted} accessibilityLiveRegion="polite">
            Loading $AZC balance...
          </Text>
        )}
      </LeanPanel>

      <LeanPanel>
        <View style={styles.rowBetween}>
          <Text variant="ui.title" color={lean.text}>
            Daily streak
          </Text>
          <Text variant="mono.value" color={lean.text}>
            {streakDays} {streakDays === 1 ? 'day' : 'days'}
          </Text>
        </View>
        <Text variant="ui.caption" color={lean.muted}>
          Play verified rounds in Season 0 to build your daily streak.
        </Text>
      </LeanPanel>

      <LeanPanel>
        <View style={styles.rowBetween}>
          <Text variant="ui.title" color={lean.text}>
            Season 0 Launch Drop
          </Text>
          <StatusChip kind="paint" label="0% platform fee" />
        </View>
        <Text variant="ui.caption" color={lean.muted}>
          Founding Devs ship with 0% platform fee during Season 0.
        </Text>
        <Text variant="ui.caption" color={seekerVerified ? colors.status.success : lean.muted}>
          {seekerVerified ? 'Eligibility: Seeker Genesis Token Verified' : 'Eligibility: SGT required to claim'}
        </Text>
        <Text variant="ui.bodyStrong" color={lean.text}>
          Drop claims unlock in Season 0
        </Text>
      </LeanPanel>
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
  statRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: spacing[4],
  },
})
