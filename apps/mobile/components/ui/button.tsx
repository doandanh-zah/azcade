// Figma: Button (151:73), Price button (2041:31066), Icon button (151:83).
import { Pressable, StyleSheet, View } from 'react-native'
import { Icon, type IconName } from '@/components/ui/icon'
import { Text } from '@/components/ui/text'
import { colors, effects, metrics, radius, spacing } from '@/theme'

type ButtonProps = {
  label: string
  onPress?: () => void
  /** Primary leads the action; Ghost is the secondary action of a pair. */
  hierarchy?: 'primary' | 'ghost'
  icon?: IconName
  disabled?: boolean
  loading?: boolean
  /** Full width buttons keep the full content width (docs/DESIGN.md rules). */
  fullWidth?: boolean
}

export function Button({ label, onPress, hierarchy = 'primary', icon, disabled, loading, fullWidth }: ButtonProps) {
  const primary = hierarchy === 'primary'
  const textColor = disabled ? colors.text.muted : primary ? colors.text.onAccent : colors.text.primary
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityState={{ disabled: !!disabled, busy: !!loading }}
      disabled={disabled || loading}
      onPress={onPress}
      style={({ pressed }) => [
        styles.button,
        fullWidth && styles.fullWidth,
        primary ? styles.primary : styles.ghost,
        pressed && (primary ? styles.primaryPressed : styles.ghostPressed),
        disabled && styles.disabled,
      ]}
    >
      {loading ? (
        <Icon name="spinner" color={textColor} size={metrics.icon.lg} spin />
      ) : icon ? (
        <Icon name={icon} color={textColor} size={metrics.icon.lg} />
      ) : null}
      <Text variant="ui.button" color={textColor}>
        {label}
      </Text>
    </Pressable>
  )
}

type PriceButtonProps = {
  label: string
  /** Formatted price, e.g. `1.5 USDC`. Never a made up value. */
  price: string
  onPress?: () => void
  disabled?: boolean
  /** Shows the spinner and `processingLabel` while the wallet signs. */
  processing?: boolean
  processingLabel?: string
}

export function PriceButton({ label, price, onPress, disabled, processing, processingLabel }: PriceButtonProps) {
  const textColor = disabled ? colors.text.muted : colors.text.onAccent
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={processing ? processingLabel : `${label}, ${price}`}
      accessibilityState={{ disabled: !!disabled, busy: !!processing }}
      disabled={disabled || processing}
      onPress={onPress}
      style={({ pressed }) => [
        styles.price,
        styles.primary,
        pressed && styles.pricePressed,
        disabled && styles.disabled,
      ]}
    >
      {processing ? (
        <>
          <Icon name="spinner" color={textColor} spin />
          <Text variant="ui.button" color={textColor}>
            {processingLabel}
          </Text>
        </>
      ) : (
        <>
          <Text variant="ui.button" color={textColor}>
            {label}
          </Text>
          <Text variant="mono.numberMd" color={textColor}>
            {price}
          </Text>
        </>
      )}
    </Pressable>
  )
}

type IconButtonProps = {
  icon: IconName
  /** Required: the button has no visible text. */
  accessibilityLabel: string
  onPress?: () => void
  disabled?: boolean
}

export function IconButton({ icon, accessibilityLabel, onPress, disabled }: IconButtonProps) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel}
      accessibilityState={{ disabled: !!disabled }}
      disabled={disabled}
      onPress={onPress}
      style={({ pressed }) => [styles.iconButton, pressed && styles.iconButtonPressed]}
    >
      <Icon name={icon} color={disabled ? colors.text.muted : colors.text.primary} />
    </Pressable>
  )
}

/** Two buttons side by side: the secondary (Ghost) on the left, the primary on the right. */
export function ButtonPair({ primary, secondary }: { primary: ButtonProps; secondary: ButtonProps }) {
  return (
    <View style={styles.pair}>
      <View style={styles.pairItem}>
        <Button {...secondary} hierarchy="ghost" fullWidth />
      </View>
      <View style={styles.pairItem}>
        <Button {...primary} hierarchy="primary" fullWidth />
      </View>
    </View>
  )
}

const styles = StyleSheet.create({
  button: {
    height: spacing[10],
    minWidth: spacing.touchTargetMin,
    paddingHorizontal: spacing[7],
    gap: spacing[3],
    borderRadius: radius.button,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    alignSelf: 'flex-start',
  },
  fullWidth: { alignSelf: 'stretch' },
  primary: { backgroundColor: colors.action.primary, boxShadow: effects.v3.glow.primary.boxShadow },
  primaryPressed: { backgroundColor: colors.action.pressed },
  ghost: { backgroundColor: colors.control.secondary },
  ghostPressed: { backgroundColor: colors.control.secondaryPressed },
  disabled: { backgroundColor: colors.surface.raised, boxShadow: [] },
  price: {
    height: metrics.tallButtonHeight,
    gap: spacing[3],
    borderRadius: radius.button,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    alignSelf: 'stretch',
  },
  pricePressed: { backgroundColor: colors.action.pressed, boxShadow: [] },
  iconButton: {
    width: spacing.touchTargetMin,
    height: spacing.touchTargetMin,
    borderRadius: radius.button,
    alignItems: 'center',
    justifyContent: 'center',
  },
  iconButtonPressed: { backgroundColor: colors.surface.raised },
  pair: { flexDirection: 'row', gap: spacing[3] },
  pairItem: { flex: 1 },
})
