// Figma: Category chip (2228:6529), Chip row (2228:6530), Chip v2 (759:1680), On device badge (2254:6674).
import { Pressable, ScrollView, StyleSheet, View } from 'react-native'
import { Icon, type IconName } from '@/components/ui/icon'
import { Text } from '@/components/ui/text'
import { colors, effects, metrics, radius, spacing } from '@/theme'

type CategoryChipProps = {
  label: string
  icon?: IconName
  selected: boolean
  onPress?: () => void
}

export function CategoryChip({ label, icon, selected, onPress }: CategoryChipProps) {
  const color = selected ? colors.text.onAccent : colors.text.primary
  return (
    <Pressable
      accessibilityRole="tab"
      accessibilityState={{ selected }}
      onPress={onPress}
      // The chip is 40 dp tall; the slop makes the touch target 44 dp.
      hitSlop={{ top: spacing[1], bottom: spacing[1] }}
      style={[styles.category, selected && styles.categorySelected]}
    >
      {icon ? <Icon name={icon} color={color} size={metrics.icon.chip} /> : null}
      <Text variant="ui.pill" color={color}>
        {label}
      </Text>
    </Pressable>
  )
}

export type ChipItem = { key: string; label: string; icon?: IconName }

/** Scrolls sideways. Exactly one chip is selected. */
export function ChipRow({
  chips,
  selectedKey,
  onSelect,
}: {
  chips: ChipItem[]
  selectedKey: string
  onSelect: (key: string) => void
}) {
  return (
    <ScrollView
      horizontal
      showsHorizontalScrollIndicator={false}
      accessibilityRole="tablist"
      contentContainerStyle={styles.row}
    >
      {chips.map((chip) => (
        <CategoryChip
          key={chip.key}
          label={chip.label}
          icon={chip.icon}
          selected={chip.key === selectedKey}
          onPress={() => onSelect(chip.key)}
        />
      ))}
    </ScrollView>
  )
}

export type StatusKind = 'success' | 'warning' | 'error' | 'paint' | 'neutral' | 'onColor'

const STATUS: Record<StatusKind, { fill: string; text: string; icon?: IconName; iconColor?: string }> = {
  success: { fill: colors.tint.success, text: colors.status.success, icon: 'check' },
  warning: { fill: colors.tint.warning, text: colors.status.warning, icon: 'alert' },
  error: { fill: colors.tint.error, text: colors.status.error, icon: 'alert' },
  paint: { fill: colors.tint.paint, text: colors.paint.text, icon: 'paint', iconColor: colors.paint.accent },
  neutral: { fill: colors.tint.neutral, text: colors.text.primary },
  onColor: { fill: colors.tint.onColor, text: colors.text.onArt, icon: 'paint' },
}

/** Status always pairs color with an icon and text (never color alone). */
export function StatusChip({ kind, label }: { kind: StatusKind; label: string }) {
  const s = STATUS[kind]
  return (
    <View style={[styles.status, { backgroundColor: s.fill }]}>
      {s.icon ? <Icon name={s.icon} color={s.iconColor ?? s.text} size={metrics.icon.md} /> : null}
      <Text variant="ui.eyebrow" color={s.text}>
        {label}
      </Text>
    </View>
  )
}

/** Marks Figma mock content (names, art, prices) until real data exists. */
export function MockBadge() {
  return <StatusChip kind="neutral" label="MOCK" />
}

/** A device game (not an AZCADE game). `onIcon` is the glass dot over a game icon. */
export function OnDeviceBadge({ style = 'inline' }: { style?: 'inline' | 'onIcon' }) {
  if (style === 'onIcon') {
    return (
      <View accessibilityLabel="On device" style={styles.onIcon}>
        <Icon name="seeker" color={colors.text.primary} size={metrics.icon.sm} />
      </View>
    )
  }
  return (
    <View style={styles.inline}>
      <Icon name="seeker" color={colors.text.primary} size={metrics.icon.xs} />
      <Text variant="ui.micro">On device</Text>
    </View>
  )
}

const styles = StyleSheet.create({
  category: {
    height: spacing[9],
    paddingLeft: metrics.chipPaddingStart,
    paddingRight: spacing[5],
    gap: metrics.iconGapTight,
    borderRadius: radius.full,
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: colors.control.secondary,
  },
  categorySelected: { backgroundColor: colors.text.primary },
  row: { gap: spacing[3], paddingHorizontal: spacing[5] },
  status: {
    paddingHorizontal: spacing[4],
    paddingVertical: spacing[2],
    gap: spacing[2],
    borderRadius: radius.full,
    flexDirection: 'row',
    alignItems: 'center',
    alignSelf: 'flex-start',
  },
  inline: {
    height: metrics.badge.inlineHeight,
    paddingLeft: metrics.badge.inlinePaddingStart,
    paddingRight: spacing[3],
    gap: spacing[2],
    borderRadius: radius.full,
    flexDirection: 'row',
    alignItems: 'center',
    alignSelf: 'flex-start',
    backgroundColor: colors.control.secondary,
  },
  onIcon: {
    width: spacing[7],
    height: spacing[7],
    borderRadius: radius.full,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: metrics.borderWidth,
    borderColor: colors.border.glassEdge,
    backgroundColor: colors.surface.glassControl,
    boxShadow: effects.surface.glassBlur.boxShadow,
  },
})
