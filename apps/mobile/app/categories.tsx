import { useQuery } from '@tanstack/react-query'
import { router } from 'expo-router'
import { Pressable, ScrollView, StyleSheet, View } from 'react-native'
import { SafeAreaView } from 'react-native-safe-area-context'
import { Icon } from '@/components/ui/icon'
import { Text } from '@/components/ui/text'
import { getClient } from '@/features/data/client'
import { Status, useCategories } from '@/features/library/shared'
import { BrowseGame, BrowseGlyph, browseStyles, browseTone } from '@/features/store/browse-ui'
import { colors, metrics, radius, spacing } from '@/theme'

const browseCategories = ['gameFi', 'action', 'puzzle', 'adventure', 'casual', 'strategy'] as const

const tabs = [
  { route: '/home', label: 'Lobby', icon: 'tab-lobby' },
  { route: '/categories', label: 'Discover', icon: 'tab-discover' },
  { route: '/library', label: 'Library', icon: 'tab-library' },
] as const

export default function Categories() {
  const categories = useCategories()
  const catalog = useQuery({ queryKey: ['catalog'], queryFn: getClient().getGames, retry: false })
  const [feature, ...games] = catalog.data ?? []
  const retry = () => {
    void catalog.refetch()
    void categories.refetch()
  }

  return (
    <SafeAreaView style={browseStyles.page}>
      <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={browseStyles.content}>
        <View style={styles.header}>
          <Text variant="display.md" color={browseTone.text} style={styles.grow} accessibilityRole="header">
            Discover
          </Text>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Search"
            style={browseStyles.hit}
            onPress={() => router.push('/search')}
          >
            <BrowseGlyph name="discover-search" />
          </Pressable>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Profile"
            style={[browseStyles.hit, styles.profile]}
            onPress={() => router.push('/profile')}
          >
            <Icon name="me" color={browseTone.text} size={metrics.icon.lg} />
          </Pressable>
        </View>
        {catalog.isError ? (
          <Status retry={retry} />
        ) : catalog.isPending ? (
          <Status />
        ) : feature ? (
          <View style={browseStyles.section}>
            <Text variant="mobileLobby.title" accessibilityRole="header" color={browseTone.text}>
              Explore games
            </Text>
            <BrowseGame game={feature} feature />
            {games.map((game) => (
              <BrowseGame game={game} key={game.id} />
            ))}
          </View>
        ) : (
          <Text variant="ui.body" color={browseTone.muted}>
            No games published yet
          </Text>
        )}
        <View style={browseStyles.section}>
          <View style={styles.header}>
            <Text variant="display.md" accessibilityRole="header" color={browseTone.text} style={styles.grow}>
              Browse by category
            </Text>
            <Pressable accessibilityRole="link" style={browseStyles.hit} onPress={() => router.push('/search')}>
              <Text variant="ui.caption" color={browseTone.primary}>
                See All
              </Text>
            </Pressable>
          </View>
          {categories.data ? (
            browseCategories.map((id) => {
              const category = categories.data.find((item) => item.id === id)
              if (!category) return null
              return (
                <Pressable
                  accessibilityRole="button"
                  key={id}
                  onPress={() => router.push({ pathname: '/search', params: { slug: id } })}
                  style={[styles.categoryRow, browseStyles.divider]}
                >
                  <View style={[styles.categoryIcon, { backgroundColor: colors.category[id].card }]}>
                    <BrowseGlyph name={`row-${id}`} />
                  </View>
                  <Text variant="ui.body" color={browseTone.text} style={styles.grow}>
                    {category.name}
                  </Text>
                  <BrowseGlyph name="chevron" />
                </Pressable>
              )
            })
          ) : catalog.isError ? null : (
            <Status retry={categories.isError ? retry : undefined} />
          )}
        </View>
      </ScrollView>
      <View accessibilityRole="tablist" style={styles.tabs}>
        {tabs.map((tab) => {
          const active = tab.route === '/categories'
          return (
            <Pressable
              key={tab.route}
              accessibilityRole="tab"
              accessibilityState={{ selected: active }}
              style={styles.tab}
              onPress={active ? undefined : () => router.replace(tab.route)}
            >
              {active && <View style={styles.indicator} />}
              <View style={styles.tabGlyph}>
                <BrowseGlyph name={tab.icon} />
              </View>
              <Text variant="mobileLobby.tab" color={active ? browseTone.text : browseTone.muted}>
                {tab.label}
              </Text>
            </Pressable>
          )
        })}
      </View>
    </SafeAreaView>
  )
}

const styles = StyleSheet.create({
  grow: { flex: 1, minWidth: spacing[0] },
  header: { flexDirection: 'row', alignItems: 'center', gap: spacing[2] },
  profile: {
    borderRadius: radius.full,
    backgroundColor: browseTone.selection,
    backgroundImage: [
      {
        type: 'linear-gradient',
        direction: 'to bottom right',
        colorStops: [{ color: browseTone.accent }, { color: colors.mobileLobby.profileEnd }],
      },
    ],
  },
  categoryRow: { flexDirection: 'row', alignItems: 'center', gap: spacing[3], minHeight: spacing.touchTargetMin },
  categoryIcon: {
    width: metrics.icon.xl + spacing[3],
    height: metrics.icon.xl + spacing[3],
    justifyContent: 'center',
    alignItems: 'center',
    borderRadius: radius.button,
  },
  tabs: { flexDirection: 'row', backgroundColor: browseTone.panel },
  tab: {
    flex: 1,
    minHeight: spacing.mobileLobby.navHeight,
    alignItems: 'center',
    justifyContent: 'center',
    gap: spacing[1],
  },
  tabGlyph: { height: metrics.icon.xl, justifyContent: 'center' },
  indicator: {
    position: 'absolute',
    top: spacing[0],
    width: spacing.mobileLobby.navIndicator,
    height: spacing.mobileLobby.navBar,
    backgroundColor: browseTone.accent,
  },
})
