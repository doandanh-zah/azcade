// Figma: Paint chip (1335:13906). Paint is a counter on the player account, never a token.
import { Pressable, StyleSheet, View } from 'react-native'
import { Icon } from '@/components/ui/icon'
import { Text } from '@/components/ui/text'
import { colors, metrics, radius, spacing } from '@/theme'

/** `balance` is already formatted. Unknown values show `[TBD]`, never a made up number. */
export function PaintChip({ balance, onPress }: { balance: string; onPress?: () => void }) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={`Paint balance ${balance}`}
      onPress={onPress}
      style={styles.target}
    >
      {({ pressed }) => (
        <View style={[styles.pill, pressed && styles.pressed]}>
          <Icon name="paint" color={colors.paint.accent} size={metrics.icon.md} />
          <Text variant="mono.value">{balance}</Text>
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
