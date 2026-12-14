// Figma: Section header v4 (2228:6503).
import { Pressable, StyleSheet, View } from 'react-native'
import { Icon } from '@/components/ui/icon'
import { Text } from '@/components/ui/text'
import { colors, metrics, spacing } from '@/theme'

const EYEBROWS = {
  season: { icon: 'paint', color: colors.paint.text },
  picks: { icon: 'seeker', color: colors.action.text },
} as const

type SectionHeaderProps = {
  title: string
  subtitle?: string
  eyebrow?: { kind: keyof typeof EYEBROWS; label: string }
  /** When set, the title row shows a chevron and opens the full page. */
  onPress?: () => void
}

export function SectionHeader({ title, subtitle, eyebrow, onPress }: SectionHeaderProps) {
  const e = eyebrow ? EYEBROWS[eyebrow.kind] : undefined
  return (
    <View>
      {eyebrow && e ? (
        <View style={styles.eyebrow}>
          <Icon name={e.icon} color={e.color} size={metrics.icon.md} />
          <Text variant="ui.eyebrow" color={e.color}>
            {eyebrow.label}
          </Text>
        </View>
      ) : null}
      <Pressable
        accessibilityRole={onPress ? 'button' : 'header'}
        disabled={!onPress}
        onPress={onPress}
        style={styles.titleRow}
      >
        <Text variant="ui.sectionTitle">{title}</Text>
        {onPress ? <Icon name="chevron" color={colors.text.muted} size={metrics.icon.lg} /> : null}
      </Pressable>
      {subtitle ? (
        <Text variant="ui.body" color={colors.text.muted}>
          {subtitle}
        </Text>
      ) : null}
    </View>
  )
}

const styles = StyleSheet.create({
  eyebrow: { flexDirection: 'row', alignItems: 'center', gap: metrics.iconGapTight },
  titleRow: {
    minHeight: spacing.touchTargetMin,
    flexDirection: 'row',
    alignItems: 'center',
    alignSelf: 'flex-start',
    gap: spacing[2],
  },
})
