// Figma: $AZC chip (1335:13906). $AZC is a non-transferable player reward balance (Decision 0011).
import { Pressable, StyleSheet, View } from 'react-native'
import { Icon } from '@/components/ui/icon'
import { Text } from '@/components/ui/text'
import { colors, metrics, radius, spacing } from '@/theme'

/** `balance` is already formatted. Unknown values show `[TBD]`, never a made up number. */
export function AzcChip({ balance, onPress }: { balance: string; onPress?: () => void }) {
  const label = balance.includes('$AZC') ? balance : `${balance} $AZC`
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={`$AZC balance ${balance}`}
      onPress={onPress}
      style={styles.target}
    >
      {({ pressed }) => (
        <View style={[styles.pill, pressed && styles.pressed]}>
          <Icon name="paint" color={colors.paint.accent} size={metrics.icon.md} />
          <Text variant="mono.value">{label}</Text>
        </View>
      )}
    </Pressable>
  )
}

const styles = StyleSheet.create({
  target: { minHeight: spacing.touchTargetMin, minWidth: spacing.touchTargetMin, justifyContent: 'center' },
  pill: {
    height: spacing[8],
    paddingHorizontal: spacing[4],
    gap: spacing[2],
    borderRadius: radius.full,
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: colors.surface.raised,
  },
  pressed: { backgroundColor: colors.tint.pressed },
})
