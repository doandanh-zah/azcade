// Figma: Toggle (2040:7564).
import { Pressable, StyleSheet, View } from 'react-native'
import { colors, metrics, radius, spacing } from '@/theme'

type ToggleProps = {
  value: boolean
  onValueChange?: (value: boolean) => void
  disabled?: boolean
  accessibilityLabel?: string
}

export function Toggle({ value, onValueChange, disabled, accessibilityLabel }: ToggleProps) {
  return (
    <Pressable
      accessibilityRole="switch"
      accessibilityLabel={accessibilityLabel}
      accessibilityState={{ checked: value, disabled: !!disabled }}
      disabled={disabled}
      onPress={() => onValueChange?.(!value)}
      style={[styles.target, disabled && styles.disabled]}
    >
      <View style={[styles.track, value ? styles.on : styles.off]}>
        <View style={styles.thumb} />
      </View>
    </Pressable>
  )
}

const THUMB = spacing[8] - metrics.toggle.thumbInset * 2

const styles = StyleSheet.create({
  target: { width: metrics.toggle.trackWidth, height: spacing.touchTargetMin, justifyContent: 'center' },
  disabled: { opacity: metrics.toggle.disabledOpacity },
  track: {
    height: spacing[8],
    paddingHorizontal: metrics.toggle.thumbInset,
    borderRadius: radius.full,
    flexDirection: 'row',
    alignItems: 'center',
  },
  on: { backgroundColor: colors.action.primary, justifyContent: 'flex-end' },
  off: { backgroundColor: colors.control.toggleOff, justifyContent: 'flex-start' },
  thumb: { width: THUMB, height: THUMB, borderRadius: radius.full, backgroundColor: colors.control.thumb },
})
