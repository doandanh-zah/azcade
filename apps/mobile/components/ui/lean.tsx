import { Image, type ImageSource } from 'expo-image'
import type { PropsWithChildren, ReactNode } from 'react'
import { Pressable, ScrollView, StyleSheet, View } from 'react-native'
import { SafeAreaView } from 'react-native-safe-area-context'
import { Icon, type IconName } from '@/components/ui/icon'
import { Text } from '@/components/ui/text'
import { cardMetrics, colors, metrics, radius, spacing } from '@/theme'

export const lean = colors.mobileLean

export function LeanPage({
  title,
  leading,
  trailing,
  children,
}: PropsWithChildren<{
  title: string
  leading?: ReactNode
  trailing?: ReactNode
}>) {
  return (
    <SafeAreaView style={styles.page}>
      <View style={styles.header}>
        {leading}
        <Text
          accessibilityRole="header"
          variant={leading ? 'ui.bodyStrong' : 'ui.largeTitle'}
          color={lean.text}
          style={styles.grow}
        >
          {title}
        </Text>
        {trailing}
      </View>
      <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={styles.content}>
        {children}
      </ScrollView>
    </SafeAreaView>
  )
}

export function LeanAction({
  label,
  onPress,
  primary,
  icon,
  busy,
}: {
  label: string
  onPress?: () => void
  primary?: boolean
  icon?: IconName
  busy?: boolean
}) {
  const ink = primary ? lean.onPrimary : lean.onSecondary
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityState={{ disabled: busy || !onPress, busy }}
      disabled={busy || !onPress}
      onPress={onPress}
      style={[styles.action, primary && styles.primary]}
    >
      {icon && <Icon name={icon} color={ink} />}
      <Text variant="ui.caption" color={ink}>
        {label}
      </Text>
    </Pressable>
  )
}

export function LeanPanel({ children }: PropsWithChildren) {
  return <View style={styles.panel}>{children}</View>
}

export function LeanRow({
  title,
  subtitle,
  image,
  label,
  onPress,
}: {
  title: string
  subtitle: string
  image?: ImageSource
  label: string
  onPress?: () => void
}) {
  return (
    <View style={styles.row}>
      <Image source={image} style={styles.tile} contentFit="cover" />
      <View style={styles.grow}>
        <Text variant="ui.bodyStrong" color={lean.text} numberOfLines={1}>
          {title}
        </Text>
        <Text variant="ui.caption" color={lean.muted} numberOfLines={1}>
          {subtitle}
        </Text>
      </View>
      <LeanAction label={label} onPress={onPress} />
    </View>
  )
}

const styles = StyleSheet.create({
  page: { flex: 1, backgroundColor: lean.background },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing[3],
    paddingHorizontal: spacing[5],
    paddingVertical: spacing[2],
  },
  content: {
    gap: spacing[3],
    paddingHorizontal: spacing[5],
    paddingTop: spacing[2],
    paddingBottom: cardMetrics.tabItemHeight + spacing[9],
  },
  grow: { flex: 1 },
  action: {
    minHeight: spacing.touchTargetMin,
    flexDirection: 'row',
    gap: spacing[2],
    paddingHorizontal: spacing[5],
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: radius.full,
    backgroundColor: lean.secondary,
    borderWidth: metrics.borderWidth,
    borderColor: lean.secondaryBorder,
  },
  primary: { backgroundColor: lean.primary, borderColor: lean.primary },
  panel: { backgroundColor: lean.panel, borderRadius: radius.card, padding: spacing[5], gap: spacing[3] },
  row: {
    minHeight: spacing.leanRow,
    borderRadius: radius.card,
    padding: spacing[3],
    gap: spacing[3],
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: lean.panel,
  },
  tile: { width: spacing[10], height: spacing[10], borderRadius: radius.button, backgroundColor: lean.raised },
})
