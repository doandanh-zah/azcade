// Figma: Pill button (759:1649), Glass pill button (2218:6478).
import { Pressable, StyleSheet, View } from 'react-native'
import { Text } from '@/components/ui/text'
import { colors, effects, metrics, radius, spacing } from '@/theme'

type Tone = 'tinted' | 'onColor' | 'solid'

const TONES: Record<Tone, { fill: string; pressed: string; text: string; disabledText: string }> = {
  tinted: {
    fill: colors.tint.action,
    pressed: colors.tint.actionPressed,
    text: colors.action.onTint,
    disabledText: colors.text.muted,
  },
  onColor: {
    fill: colors.tint.onColor,
    pressed: colors.tint.onColorPressed,
    text: colors.text.onArt,
    disabledText: colors.text.onArtMuted,
  },
  solid: {
    fill: colors.action.primary,
    pressed: colors.action.pressed,
    text: colors.text.onAccent,
    disabledText: colors.text.muted,
  },
}

type PillButtonProps = {
  /** Get, View, Play, Open. Small buttons sit at the end (right) of their row or card. */
  label: string
  onPress?: () => void
  /** Tinted on surfaces, On color over art and colored cards, Solid for the one main action. */
  tone?: Tone
  disabled?: boolean
  accessibilityLabel?: string
}

/** The visible pill is 36 dp tall; the pressable keeps a 44 dp touch target around it. */
export function PillButton({ label, onPress, tone = 'tinted', disabled, accessibilityLabel }: PillButtonProps) {
  const t = TONES[tone]
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel}
      accessibilityState={{ disabled: !!disabled }}
      disabled={disabled}
      onPress={onPress}
      style={styles.target}
    >
      {({ pressed }) => (
        <View style={[styles.pill, { backgroundColor: disabled ? colors.tint.neutral : pressed ? t.pressed : t.fill }]}>
          <Text variant="ui.pill" color={disabled ? t.disabledText : t.text}>
            {label}
          </Text>
        </View>
      )}
    </Pressable>
  )
}

/** A wide glass capsule over art (fan hero). Backdrop blur is not applied yet, see theme/tokens.ts. */
export function GlassPillButton({ label, onPress }: { label: string; onPress?: () => void }) {
  return (
    <Pressable
      accessibilityRole="button"
      onPress={onPress}
      style={({ pressed }) => [styles.glass, pressed && styles.glassPressed]}
    >
      <Text variant="ui.pill" color={colors.text.onArt}>
        {label}
      </Text>
    </Pressable>
  )
}

const styles = StyleSheet.create({
  target: {
    minHeight: spacing.touchTargetMin,
    minWidth: spacing.touchTargetMin,
    paddingVertical: spacing[2],
    flexDirection: 'row',
    alignItems: 'center',
    alignSelf: 'flex-start',
  },
  pill: {
    paddingHorizontal: spacing[5],
    paddingVertical: spacing[3],
    borderRadius: radius.full,
    alignItems: 'center',
  },
  glass: {
    height: metrics.tallButtonHeight,
    alignSelf: 'stretch',
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: radius.full,
    borderWidth: metrics.borderWidth,
    borderColor: colors.border.glassEdge,
    backgroundColor: colors.tint.onColor,
    boxShadow: effects.surface.glassBlur.boxShadow,
  },
  glassPressed: { backgroundColor: colors.tint.onColorPressed },
})
