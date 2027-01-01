import { StyleSheet, View } from 'react-native'
import { Image } from '@/components/ui/lobby-image'
import { Text } from '@/components/ui/text'
import { colors, metrics, radius } from '@/theme'

const size = metrics.profileChip

// The onboarding mark is the same Figma vector as the chip check, exported at a larger size.
const chips = {
  verified: {
    icon: require('../../assets/brand/onboarding-verified.svg'),
    color: colors.status.success,
    background: colors.mobileLobby.profileVerifiedPanel,
  },
  private: {
    icon: require('../../assets/profile/lock.svg'),
    color: colors.mobileLobby.profileHint,
    background: colors.mobileLobby.profileGuestButton,
  },
} as const

/** Status chips from Figma 3350:107 and 3350:114. */
export function ProfileChip({ kind, label }: { kind: keyof typeof chips; label: string }) {
  const { icon, color, background } = chips[kind]
  return (
    <View style={[styles.chip, { backgroundColor: background }]}>
      <View aria-hidden testID={`profile-chip-${kind}-icon`} style={styles.slot}>
        <Image source={icon} tintColor={color} contentFit="contain" style={size[kind]} />
      </View>
      <Text variant="ui.caption" color={color} style={styles.label}>
        {label}
      </Text>
    </View>
  )
}

const styles = StyleSheet.create({
  chip: {
    flexDirection: 'row',
    alignItems: 'center',
    maxWidth: '100%',
    minHeight: size.minHeight,
    gap: size.gap,
    paddingHorizontal: size.inset,
    borderRadius: radius.full,
  },
  slot: { width: size.slot, height: size.slot, flexShrink: 0, alignItems: 'center', justifyContent: 'center' },
  label: { flexShrink: 1 },
})
