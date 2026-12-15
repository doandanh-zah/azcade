// Figma: Balance card (2041:31052). Amounts come formatted from the data layer; unknown ones show `[TBD]`.
import type { ReactNode } from 'react'
import { StyleSheet, View } from 'react-native'
import { Text } from '@/components/ui/text'
import { cardMetrics as m, colors, effects, metrics, radius, spacing } from '@/theme'

export type BalanceRow = { key: string; badge: ReactNode; name: string; detail: string; amount: string }

export function BalanceCard({ address, chip, rows }: { address: string; chip?: ReactNode; rows: BalanceRow[] }) {
  return (
    <View style={styles.card}>
      <View style={styles.header}>
        <View style={styles.flex}>
          <Text variant="ui.title">Wallet balance</Text>
          <Text variant="mono.value" color={colors.text.muted}>
            {address}
          </Text>
        </View>
        {chip}
      </View>
      <View style={styles.rows}>
        {rows.map((row) => (
          <View key={row.key} style={styles.row}>
            <View style={styles.badge}>{row.badge}</View>
            <View style={styles.flex}>
              <Text variant="ui.body">{row.name}</Text>
              <Text variant="ui.caption" color={colors.text.muted}>
                {row.detail}
              </Text>
            </View>
            <Text variant="mono.numberMd">{row.amount}</Text>
          </View>
        ))}
      </View>
    </View>
  )
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  card: {
    padding: spacing[5],
    gap: spacing[4],
    borderRadius: radius.cardLarge,
    borderWidth: metrics.borderWidth,
    borderColor: colors.border.default,
    backgroundColor: colors.surface.default,
    boxShadow: effects.v3.elevation.card.boxShadow,
  },
  header: { gap: spacing[3], flexDirection: 'row', alignItems: 'center' },
  rows: { gap: spacing[1] },
  row: { minHeight: metrics.tallButtonHeight, gap: spacing[4], flexDirection: 'row', alignItems: 'center' },
  badge: {
    width: m.toastIcon,
    height: m.toastIcon,
    borderRadius: radius.full,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: colors.surface.raised,
  },
})
