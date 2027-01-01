import { useQuery, useQueryClient } from '@tanstack/react-query'
import { router } from 'expo-router'
import { Pressable, ScrollView, StyleSheet, View } from 'react-native'
import { SafeAreaView } from 'react-native-safe-area-context'
import { catalogCategories, profileInitial } from '@/features/store/catalog'
import { Text } from '@/components/ui/text'
import { useCuratedDiscovery } from '@/features/data/discovery'
import { discoverySections } from '@/features/store/discovery-presentation'
import { getClient } from '@/features/data/client'
import { Status } from '@/features/library/shared'
import { BrowseGlyph, CategoryGrid, DiscoverCollection, browseStyles, browseTone } from '@/features/store/browse-ui'
import { colors, metrics, radius, spacing } from '@/theme'

const tabs = [
  { route: '/home', label: 'Lobby', icon: 'tab-lobby' },
  { route: '/categories', label: 'Discover', icon: 'tab-discover' },
  { route: '/library', label: 'Library', icon: 'tab-library' },
] as const

export default function Categories() {
  const catalog = useQuery({ queryKey: ['catalog'], queryFn: getClient().getGames, retry: false })
  const curated = useCuratedDiscovery()
  const games = catalog.data ?? []
  const sections = discoverySections(curated.isError ? undefined : curated.data, games)
  const categories = catalogCategories(games)
  const showsGames = !catalog.isError && games.length > 0
  const initial = profileInitial(useQueryClient())
  const retry = () => {
    void catalog.refetch()
    void curated.refetch()
  }

  return (
    <SafeAreaView edges={['top', 'left', 'right']} style={browseStyles.page}>
      <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={[browseStyles.content, styles.content]}>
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
            style={browseStyles.hit}
            onPress={() => router.push('/profile')}
          >
            <View style={styles.profile}>
              <Text variant="mobileLobby.profileInitial" color={browseTone.text}>
                {initial || 'G'}
              </Text>
            </View>
          </Pressable>
        </View>
        {catalog.isError ? (
          <Status retry={retry} />
        ) : catalog.isPending ? (
          <Status />
        ) : games.length ? (
          sections.collections.length ? (
            sections.collections.map((collection, index) => (
              <View key={collection.id} style={index > 0 && styles.sectionSplit}>
                <DiscoverCollection
                  title={collection.title}
                  subtitle={collection.summary ?? undefined}
                  games={collection.games}
                />
              </View>
            ))
          ) : (
            <DiscoverCollection games={games} />
          )
        ) : (
          <Text variant="ui.body" color={browseTone.muted}>
            No games published yet
          </Text>
        )}
        {curated.isError && (
          <Pressable accessibilityRole="button" onPress={() => void curated.refetch()} style={browseStyles.hit}>
            <Text variant="ui.caption" color={browseTone.muted}>
              Could not load curated games. Try again.
            </Text>
          </Pressable>
        )}
        {categories.length > 0 && (
          <View style={[browseStyles.section, showsGames && styles.sectionSplit]}>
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
            <CategoryGrid
              categories={categories.slice(0, 6)}
              select={(id) => router.push({ pathname: '/search', params: { slug: id } })}
            />
          </View>
        )}
      </ScrollView>
      <SafeAreaView edges={['bottom']} style={styles.navSurface}>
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
    </SafeAreaView>
  )
}

const styles = StyleSheet.create({
  content: { paddingTop: spacing.mobileLobby.headerOffset, gap: spacing[4] },
  grow: { flex: 1, minWidth: spacing[0] },
  header: { flexDirection: 'row', alignItems: 'center', gap: spacing[2] },
  profile: {
    width: spacing.mobileLobby.profile,
    height: spacing.mobileLobby.profile,
    justifyContent: 'center',
    alignItems: 'center',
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
  // With the content gap, this leaves spacing[7] above the line (Figma 3303:852).
  sectionSplit: {
    marginTop: spacing[4],
    paddingTop: spacing[6],
    borderTopWidth: metrics.borderWidth,
    borderTopColor: colors.mobileLobby.line,
  },
  navSurface: {
    backgroundColor: browseTone.panel,
    borderTopWidth: metrics.borderWidth,
    borderTopColor: colors.mobileLobby.line,
  },
  tabs: { flexDirection: 'row' },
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
    borderBottomLeftRadius: spacing.mobileLobby.navBar,
    borderBottomRightRadius: spacing.mobileLobby.navBar,
    backgroundColor: browseTone.accent,
  },
})
