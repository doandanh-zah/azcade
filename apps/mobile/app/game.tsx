import { useQuery } from '@tanstack/react-query'
import { Image } from 'expo-image'
import { router, useFocusEffect, useLocalSearchParams } from 'expo-router'
import { useCallback, useState } from 'react'
import { ScrollView, StyleSheet, View } from 'react-native'
import { SafeAreaView } from 'react-native-safe-area-context'
import { Button, IconButton } from '@/components/ui/button'
import { PillButton } from '@/components/ui/pill-button'
import { SectionHeader } from '@/components/ui/section-header'
import { Text } from '@/components/ui/text'
import { Toast } from '@/components/ui/toast'
import { useSignedIn } from '@/features/auth/session'
import { getClient } from '@/features/data/client'
import { type Game, TBD } from '@/features/data/types'
import { useGameInstall } from '@/features/install/use-apk-install'
import { gameArt, imageSource, useStoreLink } from '@/features/store/catalog'
import { RoundNotice, useRound } from '@/features/store/round'
import { cardMetrics as m, colors, radius, spacing as s } from '@/theme'
import { gameHeader } from '@/theme/gradients'

const back = (
  <IconButton
    accessibilityLabel="Back"
    icon="back"
    onPress={() => (router.canGoBack() ? router.back() : router.replace('/home'))}
  />
)

export default function GameRoute() {
  const { slug } = useLocalSearchParams<{ slug: string }>()
  const client = getClient()
  const { data, error, refetch } = useQuery({
    queryKey: ['game', slug],
    queryFn: () => client.getGame(slug),
    retry: false,
  })
  useFocusEffect(
    useCallback(() => {
      void refetch()
    }, [refetch]),
  )
  if (!data)
    return (
      <SafeAreaView>
        {back}
        {error && (
          <>
            <Toast kind="offline" title="Could not load" body="Check your connection and try again." />
            <Button label="Retry" onPress={() => void refetch()} />
          </>
        )}
      </SafeAreaView>
    )
  return <GameDetail game={data} key={slug} offline={!!error} />
}

function GameDetail({ game, offline }: { game: Game; offline: boolean }) {
  const client = getClient()
  const signedIn = useSignedIn()
  const link = useStoreLink()
  const [compact, setCompact] = useState(false)
  const round = useRound(game)
  const installer = useGameInstall(game)
  const art = gameArt(game)
  const seeAll = link('/achievements', game.id)
  const { data: achievements = [] } = useQuery({
    queryKey: ['achievements', game.id],
    queryFn: () => client.getAchievements(game.id),
    enabled: signedIn,
    retry: false,
  })
  const { data: categories } = useQuery({ queryKey: ['categories'], queryFn: client.getCategories, retry: false })
  const unlocked = achievements.filter((a) => a.state.kind === 'unlocked')
  const playable = game.owned && (game.installed || installer.installed)
  const installBusy =
    installer.stage === 'downloading' || installer.stage === 'verifying' || installer.stage === 'installing'
  const installLabel =
    installer.stage === 'downloading'
      ? 'Downloading APK...'
      : installer.stage === 'verifying'
        ? 'Verifying SHA-256...'
        : installer.stage === 'installing'
          ? 'Installing...'
          : installer.stage === 'error'
            ? 'Retry install'
            : 'Install'
  const onPlay = useCallback(() => {
    void (async () => {
      const launched = await installer.launch()
      if (!launched) void round.play()
    })()
  }, [installer, round])
  const categoryName = categories?.find((c) => c.id === game.category)?.name ?? TBD
  const stats = [
    ['Category', categoryName],
    ['Made by', game.maker],
  ]
  const info = [
    ['Made by', game.maker],
    ['Category', categoryName],
    ['Size', TBD],
    ['Version', TBD],
  ]
  return (
    <SafeAreaView style={{ flex: 1 }}>
      {compact && (
        <View style={styles.row}>
          {back}
          <Text variant="ui.title" numberOfLines={1} style={{ flex: 1 }}>
            {game.name}
          </Text>
          {playable && <PillButton label="Play" tone="solid" disabled={offline || round.checking} onPress={onPlay} />}
        </View>
      )}
      <ScrollView onScroll={(e) => setCompact(e.nativeEvent.contentOffset.y > m.featureGlow)}>
        <View style={[styles.header, gameHeader(art.colors)]}>
          <Image source={imageSource(game.keyArt)} style={StyleSheet.absoluteFill} />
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
                      { color: colors.scrim.artClear },
                      { color: colors.scrim.art },
                      { color: colors.base.bg },
                    ],
                  },
                ],
              },
            ]}
          />
          <View style={{ alignSelf: 'flex-start' }}>{back}</View>
          <Image
            source={art.icon}
            style={{
              width: m.bigIcon,
              height: m.bigIcon,
              borderRadius: radius.cardLarge,
              backgroundColor: art.colors.base,
            }}
          />
          <Text variant="display.md" style={{ textAlign: 'center' }}>
            {game.name}
          </Text>
          <Text variant="ui.body">Made by {game.maker}</Text>
          {playable ? (
            <Button
              fullWidth
              label={round.checking ? 'Checking your round' : 'Play'}
              loading={round.checking}
              disabled={offline}
              onPress={onPlay}
            />
          ) : (
            <>
              <Button
                fullWidth
                label={installLabel}
                loading={installBusy}
                disabled={offline || installBusy}
                onPress={() => void installer.install()}
              />
              {installer.stage === 'error' && installer.errorMessage && (
                <Text variant="ui.caption" accessibilityRole="alert" style={{ textAlign: 'center' }}>
                  {installer.errorMessage}
                </Text>
              )}
            </>
          )}
          {round.achievement}
        </View>
        <View style={styles.content}>
          <View style={[styles.card, styles.row]}>
            {stats.map(([label, value]) => (
              <View key={label} style={{ alignItems: 'center' }}>
                <Text variant="ui.caption">{label}</Text>
                <Text variant="ui.body">{value}</Text>
              </View>
            ))}
          </View>
          {playable && (
            <View style={styles.card}>
              <View style={styles.row}>
                <Text variant="ui.title">Achievements</Text>
                <PillButton label="See all" disabled={!seeAll || !achievements.length} onPress={seeAll} />
              </View>
              <Text variant="mono.numberMd">
                {unlocked.length} of {achievements.length} unlocked
              </Text>
              <View style={{ backgroundColor: colors.surface.elevated }}>
                <View
                  style={{
                    height: s[3],
                    backgroundColor: colors.achievement.gold,
                    width: `${(unlocked.length / Math.max(1, achievements.length)) * 100}%`,
                  }}
                />
              </View>
            </View>
          )}
          <SectionHeader title="Screenshots" />
          <ScrollView horizontal contentContainerStyle={{ gap: s[4] }}>
            {game.screenshots.map((shot, i) => (
              <Image
                key={i}
                source={imageSource(shot)}
                style={{
                  width: m.rankedHeight,
                  height: m.mediaShot,
                  borderRadius: radius.card,
                  backgroundColor: art.colors.mid,
                }}
              />
            ))}
          </ScrollView>
          <SectionHeader title="About" />
          <Text variant="ui.body">{game.description}</Text>
          <SectionHeader title="Information" />
          <View style={styles.card}>
            {info.map(([label, value]) => (
              <View key={label} style={styles.row}>
                <Text variant="ui.caption">{label}</Text>
                <Text variant="mono.value">{value}</Text>
              </View>
            ))}
          </View>
        </View>
      </ScrollView>
      {offline && <Toast kind="offline" title="You are offline" body="Reconnect to load this game." />}
      <RoundNotice owner={round.owner} />
      {round.overlay}
    </SafeAreaView>
  )
}

const styles = StyleSheet.create({
  header: { alignItems: 'center', padding: s[5], gap: s[4] },
  content: { padding: s[5], gap: s[5] },
  row: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: s[3] },
  card: { padding: s[5], gap: s[4], borderRadius: radius.cardLarge, backgroundColor: colors.surface.default },
})
