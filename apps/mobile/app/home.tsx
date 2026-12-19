import { skipToken, useQuery } from '@tanstack/react-query'
import { Image } from 'expo-image'
import { router, useFocusEffect, useLocalSearchParams } from 'expo-router'
import { useCallback, useState } from 'react'
import { Pressable, ScrollView, StyleSheet, View } from 'react-native'
import { SafeAreaView, useSafeAreaInsets } from 'react-native-safe-area-context'
import { Button, IconButton } from '@/components/ui/button'
import { BigIconRow, CategoryTile, MediaCard, RankedChartCard, RowCard } from '@/components/ui/cards'
import { LargeTitleHeader } from '@/components/ui/chrome'
import { GlassPillButton } from '@/components/ui/pill-button'
import { SectionHeader } from '@/components/ui/section-header'
import { Text } from '@/components/ui/text'
import { getClient } from '@/features/data/client'
import type { Game } from '@/features/data/types'
import { gameArt, imageSource, useStoreLink } from '@/features/store/catalog'
import { RoundNotice } from '@/features/store/round'
import { cardMetrics as m, colors, radius, spacing as s } from '@/theme'
import { gameHeader } from '@/theme/gradients'

export default function Home() {
  const client = getClient()
  const link = useStoreLink()
  const { visit } = useLocalSearchParams<{ visit?: string }>()
  const { data: played } = useQuery<string[] | null>({
    queryKey: ['played-games'],
    queryFn: skipToken,
    initialData: visit === 'first' ? [] : null,
  })
  const insets = useSafeAreaInsets()
  const [compact, setCompact] = useState(false)
  const catalog = useQuery({
    queryKey: ['home'],
    retry: false,
    queryFn: async () => Promise.all([client.getDiscovery(), client.getCategories(), client.getLibrary()]),
  })
  const device = useQuery({ queryKey: ['device-games'], queryFn: client.deviceGames.list, retry: false })
  const { refetch } = device
  useFocusEffect(
    useCallback(() => {
      void refetch()
    }, [refetch]),
  )

  const searchButton = <IconButton accessibilityLabel="Search" icon="search" onPress={link('/search')} />
  const header = <LargeTitleHeader title="Home" trailing={searchButton} />

  if (!catalog.data)
    return (
      <SafeAreaView style={{ flex: 1 }}>
        {header}
        {catalog.error ? (
          <View style={styles.panel}>
            <Text variant="ui.title">Could not load</Text>
            <Text variant="ui.body">Check your connection and try again.</Text>
            <Button
              fullWidth
              label="Retry"
              onPress={() => {
                void catalog.refetch()
                void device.refetch()
              }}
            />
          </View>
        ) : (
          <View
            accessibilityLabel="Loading"
            style={{ height: m.featureGlow, backgroundColor: colors.surface.elevated }}
          />
        )}
      </SafeAreaView>
    )

  const [discovery, categories, library] = catalog.data
  const open = (game: Game) => () => router.push({ pathname: '/game', params: { slug: game.id } })
  const card = (game: Game) => ({
    name: game.name,
    game: gameArt(game),
    subtitle: game.description,
    onPress: open(game),
    action: { label: 'View', onPress: open(game) },
  })
  const games = library
    .filter((g) => (played ? played.includes(g.id) : g.installed))
    .map((g) => ({ ...gameArt(g), name: g.name, key: g.id, onPress: open(g) }))
  const local =
    played?.length !== 0 && device.data?.enabled
      ? device.data.games.map((g) => ({
          key: g.packageName,
          name: g.name,
          onDevice: true,
          icon: imageSource(g.icon),
          colors: colors.game.tideTiles,
          onPress: link('/device-game', g.packageName),
        }))
      : []
  const [featured, ...more] = discovery.newOnAzcade
  const [lead, second] = discovery.topCharts
  const panels = discovery.topCharts.slice(0, 3)
  const picks = { kind: 'picks', label: 'AZCADE picks' } as const
  const ranked = (list: Game[]) => (
    <View style={styles.grid}>
      {list.map((game, i) => (
        <RankedChartCard key={game.id} {...card(game)} rank={i + 1} />
      ))}
    </View>
  )

  return (
    <SafeAreaView style={{ flex: 1 }}>
      <ScrollView
        contentContainerStyle={{ paddingBottom: m.bigIcon }}
        onScroll={(e) => setCompact(e.nativeEvent.contentOffset.y > m.featureGlow)}
      >
        {lead ? (
          <View style={gameHeader(gameArt(lead).colors)}>
            <View style={[StyleSheet.absoluteFill, styles.fan]}>
              {panels.map((game) => (
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel={`View ${game.name}`}
                  key={game.id}
                  onPress={open(game)}
                  style={{
                    flex: 1,
                    backgroundColor: gameArt(game).colors.card,
                  }}
                >
                  <Image source={imageSource(game.keyArt)} style={StyleSheet.absoluteFill} />
                </Pressable>
              ))}
            </View>
            <View
              pointerEvents="none"
              style={[
                StyleSheet.absoluteFill,
                {
                  backgroundImage: [
                    {
                      type: 'linear-gradient',
                      direction: 'to bottom',
                      colorStops: [
                        { color: colors.scrim.art },
                        { color: colors.scrim.artClear },
                        { color: colors.scrim.art },
                        { color: colors.base.bg },
                      ],
                    },
                  ],
                },
              ]}
            />
            {header}
            <View pointerEvents="none" style={{ height: m.featureGlow }} />
            <View style={styles.hero}>
              <Text variant="ui.eyebrowCaps">AZCADE picks</Text>
              <Text variant="display.hero">Built for Seeker</Text>
              <Text variant="ui.body">Published games for Solana Seeker</Text>
              <GlassPillButton label="View collection" onPress={link('/search') ?? open(lead)} />
            </View>
          </View>
        ) : (
          <>
            {header}
            <View style={styles.panel}>
              <Text variant="ui.title">No games yet</Text>
              <Text variant="ui.body">Published Seeker games will appear here.</Text>
              <Button fullWidth label="Refresh" onPress={() => void catalog.refetch()} />
            </View>
          </>
        )}
        {games.length + local.length > 0 && (
          <>
            <View style={styles.margin}>
              <SectionHeader title="Continue playing" onPress={link('/library')} />
            </View>
            <BigIconRow games={[...games.slice(0, 1), ...local.slice(0, 1), ...games.slice(1), ...local.slice(1)]} />
          </>
        )}
        {lead && (
          <View style={styles.margin}>
            <SectionHeader title="Browse categories" onPress={link('/categories')} />
            <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.row}>
              {categories.map(
                (category, index) =>
                  index % 2 === 0 && (
                    <View key={category.id} style={{ gap: s[4] }}>
                      {categories.slice(index, index + 2).map((c) => (
                        <CategoryTile
                          key={c.id}
                          name={c.name}
                          tile={colors.category[c.id]}
                          icons={[gameArt(lead), gameArt(second ?? lead)]}
                          onPress={link('/search', c.id)}
                        />
                      ))}
                    </View>
                  ),
              )}
            </ScrollView>
            <SectionHeader title="Top charts" subtitle="Featured games on Seeker" eyebrow={picks} />
            {ranked(discovery.topCharts)}
            <SectionHeader title="New on AZCADE" />
            {featured && <MediaCard {...card(featured)} eyebrow="New this week" />}
            {more.map((game) => (
              <RowCard key={game.id} {...card(game)} />
            ))}
          </View>
        )}
      </ScrollView>
      {compact && (
        <View style={[styles.sticky, { top: insets.top }]}>
          <LargeTitleHeader compact title="Home" trailing={searchButton} />
        </View>
      )}
      <RoundNotice />
    </SafeAreaView>
  )
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', alignItems: 'center', gap: s[4] },
  margin: { padding: s[5], gap: s[4] },
  panel: {
    padding: s[6],
    margin: s[5],
    gap: s[4],
    backgroundColor: colors.surface.default,
    borderRadius: radius.cardLarge,
    alignItems: 'center',
  },
  fan: { flexDirection: 'row', overflow: 'hidden' },
  hero: { alignItems: 'center', padding: s[8], gap: s[3], justifyContent: 'center' },
  grid: { flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'space-between', rowGap: s[4] },
  sticky: { position: 'absolute', width: '100%' },
})
