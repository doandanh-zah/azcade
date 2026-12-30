import { useQuery, useQueryClient } from '@tanstack/react-query'
import { router } from 'expo-router'
import { useState } from 'react'
import { Pressable, ScrollView, StyleSheet, View } from 'react-native'
import { SafeAreaView } from 'react-native-safe-area-context'
import { type BrowseFormat, gamesForFormat, profileInitial } from '@/features/store/catalog'
import { Text } from '@/components/ui/text'
import { getClient } from '@/features/data/client'
import { Status, useCategories } from '@/features/library/shared'
import {
  BrowseFormats,
  BrowseGlyph,
  CategoryGrid,
  DiscoverCollection,
  browseStyles,
  browseTone,
} from '@/features/store/browse-ui'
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
  const [format, setFormat] = useState<BrowseFormat>('all')
  const games = gamesForFormat(catalog.data ?? [], format)
  const initial = profileInitial(useQueryClient())
  const retry = () => {
    void catalog.refetch()
    void categories.refetch()
  }

  return (
    <SafeAreaView style={browseStyles.page}>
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
        <BrowseFormats
          quickSearch={format === 'all'}
          selected={format}
          select={setFormat}
          search={(quick) => router.push({ pathname: '/search', params: { quick } })}
        />
        {catalog.isError ? (
          <Status retry={retry} />
        ) : catalog.isPending ? (
          <Status />
        ) : games.length ? (
          <DiscoverCollection games={games} />
        ) : (
          <Text variant="ui.body" color={browseTone.muted}>
            {catalog.data?.length ? 'No results' : 'No games published yet'}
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
            <CategoryGrid
              categories={categories.data.filter(({ id }) => browseCategories.some((key) => key === id))}
              select={(id) => router.push({ pathname: '/search', params: { slug: id } })}
            />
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
