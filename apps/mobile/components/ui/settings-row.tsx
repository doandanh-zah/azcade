// Figma: Settings row (2040:28254).
import type { ReactNode } from 'react'
import { Pressable, StyleSheet, View } from 'react-native'
import { Icon, type IconName } from '@/components/ui/icon'
import { Text } from '@/components/ui/text'
import { Toggle } from '@/components/ui/toggle'
import { colors, metrics, radius, spacing } from '@/theme'

type Trailing =
  | { kind: 'nav' }
  | { kind: 'value'; value: string }
  | { kind: 'info'; value: string }
  | { kind: 'toggle'; value: boolean; onValueChange: (value: boolean) => void }
  | { kind: 'badge'; badge: ReactNode }
  | { kind: 'destructive' }

type SettingsRowProps = { title: string; icon: IconName; onPress?: () => void } & Trailing

export function SettingsRow(props: SettingsRowProps) {
  const { title, icon, onPress } = props
  const destructive = props.kind === 'destructive'
  const tint = destructive ? colors.paint.text : colors.text.primary
  const body = (
    <>
      <View style={[styles.leading, destructive && styles.leadingDestructive]}>
        <Icon name={icon} color={tint} size={metrics.icon.lg} />
      </View>
      <Text variant="ui.body" color={tint} style={styles.title} numberOfLines={1}>
        {title}
      </Text>
      {props.kind === 'value' ? (
        <Text variant="mono.value" color={colors.text.muted}>
          {props.value}
        </Text>
      ) : null}
      {props.kind === 'nav' || props.kind === 'value' ? (
        <Icon name="chevron" color={colors.text.muted} size={metrics.icon.lg} />
      ) : null}
      {props.kind === 'info' ? (
        <Text variant="ui.body" color={colors.text.muted}>
          {props.value}
        </Text>
      ) : null}
      {props.kind === 'toggle' ? (
        <Toggle value={props.value} onValueChange={props.onValueChange} accessibilityLabel={title} />
      ) : null}
      {props.kind === 'badge' ? props.badge : null}
    </>
  )
  if (props.kind === 'toggle' || props.kind === 'info' || props.kind === 'badge' || !onPress) {
    return <View style={styles.row}>{body}</View>
  }
  return (
    <Pressable
      accessibilityRole="button"
      onPress={onPress}
      style={({ pressed }) => [styles.row, pressed && styles.pressed]}
    >
      {body}
    </Pressable>
  )
}

const styles = StyleSheet.create({
  row: {
    height: metrics.settingsRowHeight,
    paddingLeft: spacing[5],
    paddingRight: spacing[4],
    gap: spacing[4],
    flexDirection: 'row',
    alignItems: 'center',
  },
  pressed: { backgroundColor: colors.tint.pressed },
  leading: {
    width: spacing[8],
    height: spacing[8],
    borderRadius: radius.chip,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: colors.surface.raised,
  },
  leadingDestructive: { backgroundColor: colors.tint.paint },
  title: { flex: 1 },
})
