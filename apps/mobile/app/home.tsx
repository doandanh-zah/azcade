import { skipToken, useQuery } from '@tanstack/react-query'
import { router, useFocusEffect, useLocalSearchParams } from 'expo-router'
import { useCallback, useState } from 'react'
import { Modal, Pressable, ScrollView, StyleSheet, View } from 'react-native'
import { Image } from 'expo-image'
import { SafeAreaView, useSafeAreaInsets } from 'react-native-safe-area-context'
import { Button, IconButton } from '@/components/ui/button'
import {
  BigIconRow,
  CategoryTile,
  FeatureCard,
  LiveCard,
  MediaCard,
  RankedChartCard,
  RowCard,
} from '@/components/ui/cards'
import { LargeTitleHeader, Sheet } from '@/components/ui/chrome'
import { PaintChip } from '@/components/ui/paint-chip'
import { GlassPillButton } from '@/components/ui/pill-button'
import { SectionHeader } from '@/components/ui/section-header'
import { Text } from '@/components/ui/text'
import { getClient } from '@/features/data/client'
import { type Game, TBD } from '@/features/data/types'
import { gameArt, imageSource, useStoreLink } from '@/features/store/catalog'
import { RoundNotice } from '@/features/store/round'
import { cardMetrics as m, colors, radius, spacing as s } from '@/theme'
import { gameHeader } from '@/theme/gradients'

export default function Home() {
  const client = getClient()
  const link = useStoreLink()
  const { visit } = useLocalSearchParams<{ visit?: string }>()
  // Gate 1 mock history. A first visit starts empty even when the phone has preinstalled games.
  const { data: played } = useQuery<string[] | null>({
    queryKey: ['played-games'],
    queryFn: skipToken,
    initialData: visit === 'first' ? [] : null,
  })
  const insets = useSafeAreaInsets()
  const [compact, setCompact] = useState(false)
  const [sheet, setSheet] = useState(false)
  const catalog = useQuery({
    queryKey: ['home'],
    retry: false,
    queryFn: async () =>
      Promise.all([client.getDiscovery(), client.getCategories(), client.getLibrary(), client.getCurrentSeason()]),
  })
  const player = useQuery({ queryKey: ['player'], queryFn: client.getPlayer, retry: false })
  const device = useQuery({ queryKey: ['device-games'], queryFn: client.deviceGames.list, retry: false })
  const { refetch } = device
  useFocusEffect(
    useCallback(() => {
      void refetch()
    }, [refetch]),
  )
  const paint = player.data?.paint
  const profile = <IconButton accessibilityLabel="Profile" icon="me" onPress={link('/profile')} />
  const header = (
    <LargeTitleHeader
      title="Home"
      trailing={
        <View style={styles.row}>
          <PaintChip balance={paint?.balance.toString() ?? TBD} onPress={() => setSheet(true)} />
          {profile}
        </View>
      }
    />
  )
  if (!catalog.data || !paint)
    return (
      <SafeAreaView>
        {header}
        {catalog.error || player.error ? (
          <View style={styles.panel}>
            <Text variant="ui.title">Could not load</Text>
            <Text variant="ui.body">Check your connection and try again.</Text>
            <Button
              fullWidth
              label="Retry"
              onPress={() => {
                void catalog.refetch()
                void player.refetch()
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
  const [discovery, categories, library, season] = catalog.data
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
  const panels = [discovery.topPaid[0], lead, discovery.topCharts[3]].filter(Boolean)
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
        {lead && (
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
              <Text variant="ui.body">Short rounds that earn paint</Text>
              <GlassPillButton label="View collection" onPress={link('/search') ?? open(lead)} />
            </View>
          </View>
        )}
        {games.length + local.length > 0 && (
          <>
            <View style={styles.margin}>
              <SectionHeader title="Continue playing" onPress={link('/library')} />
            </View>
            <BigIconRow games={[...games.slice(0, 1), ...local.slice(0, 1), ...games.slice(1), ...local.slice(1)]} />
          </>
        )}
        <View style={styles.margin}>
          <SectionHeader title="Earn paint today" eyebrow={{ kind: 'season', label: season.name }} />
          {lead && (
            <FeatureCard
              glow={gameArt(lead).colors}
              title="Play a round, earn paint"
              body="Every verified round adds paint to your balance, up to the daily cap. Spend it on the Season 0 canvas."
              action={{ label: 'Earn paint today', onPress: open(lead) }}
            />
          )}
          <SectionHeader title="Browse categories" onPress={link('/categories')} />
          {lead && (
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
          )}
          <SectionHeader
            title="Canvas live"
            eyebrow={{ kind: 'season', label: season.name }}
            onPress={link('/canvas')}
          />
          <LiveCard
            chip="Live now"
            title="City canvas"
            subtitle={`Your rank ${player.data?.rank ?? TBD}`}
            art={
              <View style={styles.hero}>
                <Text variant="display.hero">{season.name} canvas</Text>
                <Text variant="ui.body">Paint the city with players on Seeker</Text>
              </View>
            }
            action={{ label: 'Open canvas', onPress: link('/canvas') }}
          />
          <SectionHeader title="Top charts" subtitle="The most played games this week" eyebrow={picks} />
          {ranked(discovery.topCharts)}
          <SectionHeader title="New on AZCADE" />
          {featured && <MediaCard {...card(featured)} eyebrow="New this week" />}
          {more.map((game) => (
            <RowCard key={game.id} {...card(game)} />
          ))}
          <SectionHeader title="Top paid" />
          {ranked(discovery.topPaid)}
        </View>
      </ScrollView>
      {compact && (
        <View style={[styles.sticky, { top: insets.top }]}>
          <LargeTitleHeader compact title="Home" trailing={profile} />
        </View>
      )}
      <RoundNotice />
      <Modal visible={sheet} transparent onRequestClose={() => setSheet(false)}>
        <Pressable style={styles.scrim} onPress={() => setSheet(false)}>
          <Sheet>
            <View style={styles.row}>
              <Text variant="ui.title" style={{ flex: 1 }}>
                Paint today
              </Text>
              <IconButton icon="close" accessibilityLabel="Close" onPress={() => setSheet(false)} />
            </View>
            <Text variant="ui.body">Earn paint today</Text>
            <View style={{ backgroundColor: colors.surface.raised }}>
              <View
                style={{
                  height: s[3],
                  backgroundColor: colors.paint.accent,
                  width: `${paint.dailyCap ? (paint.earnedToday / paint.dailyCap) * 100 : 0}%`,
                }}
              />
            </View>
            <Text variant="mono.numberMd">
              {paint.earnedToday} of {paint.dailyCap}
            </Text>
            {lead && (
              <Button
                label="Play a game"
                onPress={() => {
                  setSheet(false)
                  open(lead)()
                }}
              />
            )}
          </Sheet>
        </Pressable>
      </Modal>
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
  scrim: { flex: 1, justifyContent: 'flex-end', backgroundColor: colors.scrim.modal },
})
