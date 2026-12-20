// Figma: Tab bar v4 (2217:6479), Large title header (767:1618), sheet shell (Device games sheet 2255:6725).
// Glass and material surfaces have no backdrop blur yet: blur needs expo-blur, not approved (see PR).
import type { ReactNode } from 'react'
import { Pressable, StyleSheet, View } from 'react-native'
import { Icon, type IconName } from '@/components/ui/icon'
import { Text } from '@/components/ui/text'
import { cardMetrics as m, colors, effects, metrics, radius, spacing } from '@/theme'

export type TabKey = 'home' | 'rewards' | 'library' | 'profile'

const TABS: { key: TabKey; label: string; icon: IconName }[] = [
  { key: 'home', label: 'Home', icon: 'home' },
  { key: 'rewards', label: 'Rewards', icon: 'paint' },
  { key: 'library', label: 'Library', icon: 'library' },
  { key: 'profile', label: 'Profile', icon: 'me' },
]

/** Floating glass capsule with the 4 root tabs (Home, Rewards, Library, Profile). Canvas stays hidden until Phase 3. */
export function TabBar({ active, onSelect }: { active: TabKey; onSelect: (key: TabKey) => void }) {
  return (
    <View accessibilityRole="tablist" style={styles.tabBar}>
      {TABS.map((tab) => {
        const selected = tab.key === active
        const color = selected ? colors.mobileLean.text : colors.mobileLean.muted
        return (
          <Pressable
            key={tab.key}
            accessibilityRole="tab"
            accessibilityState={{ selected }}
            onPress={() => onSelect(tab.key)}
            style={[styles.tab, selected && styles.tabSelected]}
          >
            <Icon name={tab.icon} color={selected ? colors.mobileLean.accent : color} size={m.tabIcon} />
            <Text variant="ui.micro" color={color}>
              {tab.label}
            </Text>
          </Pressable>
        )
      })}
    </View>
  )
}

/** Page large title. `compact` is the sticky header after scroll (material tint and a hairline). */
export function LargeTitleHeader({
  title,
  compact,
  trailing,
}: {
  title: string
  compact?: boolean
  trailing?: ReactNode
}) {
  return (
    <View style={compact ? styles.headerCompact : styles.headerLarge}>
      <Text
        variant={compact ? 'ui.title' : 'ui.largeTitle'}
        accessibilityRole="header"
        style={styles.headerTitle}
        numberOfLines={1}
      >
        {title}
      </Text>
      {trailing}
    </View>
  )
}

/** Bottom sheet shell: grabber, then content. The modal and its scrim belong to the screen. */
export function Sheet({ children }: { children: ReactNode }) {
  return (
    <View style={styles.sheet}>
      <View style={styles.grabber} />
      {children}
    </View>
  )
}

const styles = StyleSheet.create({
  tabBar: {
    marginHorizontal: spacing[3],
    padding: spacing[2],
    borderRadius: radius.full,
    flexDirection: 'row',
    borderWidth: metrics.borderWidth,
    borderColor: colors.mobileLean.border,
    backgroundColor: colors.mobileLean.raised,
  },
  tab: {
    flex: 1,
    height: m.tabItemHeight,
    gap: spacing[1],
    borderRadius: radius.full,
    alignItems: 'center',
    justifyContent: 'center',
  },
  tabSelected: { backgroundColor: colors.mobileLean.selection },
  headerLarge: {
    paddingHorizontal: spacing[5],
    paddingVertical: spacing[3],
    gap: spacing[3],
    flexDirection: 'row',
    alignItems: 'center',
  },
  headerCompact: {
    minHeight: spacing.touchTargetMin,
    paddingHorizontal: spacing[5],
    gap: spacing[3],
    flexDirection: 'row',
    alignItems: 'center',
    borderBottomWidth: metrics.borderWidth,
    borderBottomColor: colors.border.default,
    backgroundColor: colors.material.header,
  },
  headerTitle: { flex: 1 },
  sheet: {
    paddingTop: spacing[3],
    paddingHorizontal: spacing[7],
    paddingBottom: spacing[8],
    gap: spacing[5],
    borderTopLeftRadius: radius.sheet,
    borderTopRightRadius: radius.sheet,
    backgroundColor: colors.surface.elevated,
    boxShadow: effects.v3.material.sheet.boxShadow,
  },
  grabber: {
    width: m.grabberWidth,
    height: m.grabberHeight,
    borderRadius: radius.full,
    alignSelf: 'center',
    backgroundColor: colors.control.secondary,
  },
})
