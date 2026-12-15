// Figma: Toast v2 (811:2238), Achievement toast (2266:6782).
import type { ReactNode } from 'react'
import { StyleSheet, View } from 'react-native'
import { IconButton } from '@/components/ui/button'
import { StatusChip } from '@/components/ui/chip'
import { Icon, type IconName } from '@/components/ui/icon'
import { Text } from '@/components/ui/text'
import { cardMetrics as m, colors, effects, metrics, radius, spacing } from '@/theme'

export type ToastKind = 'paintEarned' | 'sprayed' | 'error' | 'offline'

const KINDS: Record<ToastKind, { icon: IconName; tint: string; iconColor: string; title: string }> = {
  paintEarned: { icon: 'paint', tint: colors.tint.paint, iconColor: colors.paint.accent, title: colors.paint.text },
  sprayed: { icon: 'check', tint: colors.tint.success, iconColor: colors.status.success, title: colors.text.primary },
  error: { icon: 'alert', tint: colors.tint.error, iconColor: colors.status.error, title: colors.text.primary },
  offline: { icon: 'offline', tint: colors.tint.neutral, iconColor: colors.text.primary, title: colors.text.primary },
}

export function Toast({
  kind,
  title,
  body,
  onClose,
}: {
  kind: ToastKind
  title: string
  body: string
  onClose?: () => void
}) {
  const k = KINDS[kind]
  return (
    <View accessibilityRole="alert" style={[styles.toast, styles.solid]}>
      <View style={[styles.lead, { backgroundColor: k.tint }]}>
        <Icon name={k.icon} color={k.iconColor} size={metrics.icon.lg} />
      </View>
      <View style={styles.text}>
        <Text variant="ui.bodyStrong" color={k.title}>
          {title}
        </Text>
        <Text variant="ui.caption" color={colors.text.muted}>
          {body}
        </Text>
      </View>
      {onClose ? <IconButton icon="close" accessibilityLabel="Dismiss" onPress={onClose} /> : null}
    </View>
  )
}

/**
 * In app: glass. SDK overlay: solid elevated, drawn by the SDK over a game. `reward` is the paint chip
 * label; when the daily cap is reached, pass the cap copy instead (the achievement still unlocks).
 */
export function AchievementToast({
  variant,
  icon,
  name,
  reward,
  capReached,
  capMessage,
}: {
  variant: 'inApp' | 'sdkOverlay'
  icon: ReactNode
  name: string
  reward: string
  capReached?: boolean
  /** Frame 12c: move the longer cap explanation onto its own line. */
  capMessage?: string
}) {
  return (
    <View accessibilityRole="alert" style={[styles.toast, variant === 'inApp' ? styles.glass : styles.overlay]}>
      <View style={styles.art}>
        <View style={styles.artIcon}>{icon}</View>
        <View style={styles.badge}>
          <Icon name="check" color={colors.achievement.onGold} size={metrics.icon.md} />
        </View>
      </View>
      <View style={styles.text}>
        <Text variant="ui.caption" color={colors.achievement.text} numberOfLines={1}>
          Achievement unlocked
        </Text>
        <Text variant="ui.title" numberOfLines={1}>
          {name}
        </Text>
        {capReached && capMessage ? (
          <Text variant="ui.caption" color={colors.text.muted}>
            {capMessage}
          </Text>
        ) : null}
      </View>
      {capReached && capMessage ? null : <StatusChip kind={capReached ? 'neutral' : 'paint'} label={reward} />}
    </View>
  )
}

const styles = StyleSheet.create({
  toast: {
    padding: spacing[4],
    gap: spacing[4],
    borderRadius: radius.cardLarge,
    flexDirection: 'row',
    alignItems: 'center',
  },
  solid: { backgroundColor: colors.surface.raised },
  glass: {
    borderWidth: metrics.borderWidth,
    borderColor: colors.border.glassEdge,
    backgroundColor: colors.surface.glassControl,
    boxShadow: effects.surface.glassBlur.boxShadow,
  },
  overlay: {
    borderWidth: metrics.borderWidth,
    borderColor: colors.border.strong,
    backgroundColor: colors.surface.elevated,
    boxShadow: effects.v3.elevation.card.boxShadow,
  },
  lead: {
    width: m.toastIcon,
    height: m.toastIcon,
    borderRadius: radius.full,
    alignItems: 'center',
    justifyContent: 'center',
  },
  text: { flex: 1 },
  art: { width: m.achievementArt, height: m.achievementArt },
  artIcon: { width: m.achievementIcon, height: m.achievementIcon, borderRadius: radius.button, overflow: 'hidden' },
  badge: {
    position: 'absolute',
    right: spacing[0],
    bottom: spacing[0],
    width: m.achievementBadge,
    height: m.achievementBadge,
    borderRadius: radius.full,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: colors.achievement.gold,
  },
})
