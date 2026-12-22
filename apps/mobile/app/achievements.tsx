import { useQuery } from '@tanstack/react-query'
import { Image, type ImageSource } from 'expo-image'
import { router, useLocalSearchParams } from 'expo-router'
import { useState } from 'react'
import { Pressable, ScrollView, StyleSheet, View } from 'react-native'
import { SafeAreaView } from 'react-native-safe-area-context'
import { Icon } from '@/components/ui/icon'
import { Text } from '@/components/ui/text'
import { useSignedIn } from '@/features/auth/session'
import { getClient } from '@/features/data/client'
import { type Achievement, type Game } from '@/features/data/types'
import { getApkInstaller } from '@/features/install/apk-installer'
import { matchesInstalledGame, useInstalledAzcadeGames } from '@/features/install/use-apk-install'
import { AchievementProgress } from '@/features/profile/profile-screen'
import { imageSource } from '@/features/store/catalog'
import { colors, metrics, radius, spacing } from '@/theme'

const tone = colors.mobileLean
const palette = colors.mobileLobby
const size = spacing.mobileLobby

type AchievementPresentation = Achievement & { artwork?: ImageSource; completionRate?: string }
interface GameAchievements {
  game: Game
  items: AchievementPresentation[]
  played?: string
}

function statusLabel({ state }: Achievement) {
  if (state.kind === 'unlocked') return `Unlocked ${state.unlockedAt.slice(0, 10)}`
  if (state.kind === 'secret') return 'Secret'
  return state.progress ? `${state.progress.current} / ${state.progress.target}` : 'Locked'
}

function AchievementGroup({ game, items, played }: GameAchievements) {
  const installed = useInstalledAzcadeGames()
  const entry = installed.data?.find((row) => matchesInstalledGame(game, row))
  const packageName = entry && (entry.packageName ?? game.packageName)
  const [launchError, setLaunchError] = useState(false)
  async function open(pkg: string) {
    setLaunchError(false)
    try {
      setLaunchError(!(await getApkInstaller().launchGame(pkg)))
    } catch {
      setLaunchError(true)
    }
  }
  return (
    <View style={styles.list}>
      <View style={styles.game}>
        <Image source={imageSource(game.icon)} style={styles.gameIcon} contentFit="cover" />
        <View style={styles.copy}>
          <Text variant="ui.title">{game.name}</Text>
          {played && (
            <Text variant="ui.caption" color={palette.profileHint}>
              {played}
            </Text>
          )}
        </View>
        {packageName && (
          <Pressable accessibilityRole="button" style={styles.openHit} onPress={() => void open(packageName)}>
            <View style={styles.open}>
              <Text variant="mobileLobby.cardAction" color={tone.background}>
                Open
              </Text>
            </View>
          </Pressable>
        )}
      </View>
      {launchError && (
        <Text variant="ui.caption" accessibilityRole="alert">
          Could not open this game.
        </Text>
      )}
      <AchievementProgress
        total={items.length}
        unlocked={items.filter((item) => item.state.kind === 'unlocked').length}
      />
      <View style={styles.items}>
        {items.map((item) => {
          const muted = item.state.kind !== 'unlocked'
          return (
            <View key={item.id} style={styles.row}>
              <Image
                source={item.artwork ?? imageSource(game.icon)}
                style={styles.achievementIcon}
                contentFit="cover"
              />
              <View style={styles.rowCopy}>
                <View style={styles.copy}>
                  <Text variant="ui.title" color={muted ? palette.profileHint : tone.text}>
                    {item.title ?? 'Secret achievement'}
                  </Text>
                  <Text variant="ui.caption" color={palette.profileHint}>
                    {statusLabel(item)}
                  </Text>
                </View>
                {item.completionRate && (
                  <Text variant="ui.caption" color={palette.profileHint}>
                    {item.completionRate}
                  </Text>
                )}
              </View>
            </View>
          )
        })}
      </View>
    </View>
  )
}

export default function Achievements() {
  const { slug } = useLocalSearchParams<{ slug?: string }>()
  const signedIn = useSignedIn()
  const client = getClient()
  const { data, isError } = useQuery({
    queryKey: ['achievement-list', slug],
    enabled: signedIn,
    retry: false,
    queryFn: async () => {
      const games = slug ? [await client.getGame(slug)] : await client.getGames()
      return Promise.all(games.map(async (game) => ({ game, items: await client.getAchievements(game.id) })))
    },
  })
  return (
    <SafeAreaView style={styles.page}>
      <View style={styles.header}>
        <Pressable
          style={styles.back}
          accessibilityRole="button"
          accessibilityLabel="Back"
          onPress={() => (router.canGoBack?.() ? router.back() : router.replace('/profile'))}
        >
          <Icon name="back" color={tone.text} />
        </Pressable>
        <Text variant="ui.title" accessibilityRole="header" style={styles.title}>
          Achievements
        </Text>
        <View style={styles.backSpacer} />
      </View>
      <ScrollView contentContainerStyle={styles.content}>
        {!signedIn ? (
          <Text variant="ui.body">Connect your wallet in Profile to view achievements.</Text>
        ) : data ? (
          data.length ? (
            data.map((group) => <AchievementGroup key={group.game.id} {...group} />)
          ) : (
            <Text variant="ui.body">No achievements yet.</Text>
          )
        ) : (
          <Text variant="ui.body" accessibilityLiveRegion="polite">
            {isError ? 'Could not load achievements.' : 'Loading achievements…'}
          </Text>
        )}
      </ScrollView>
    </SafeAreaView>
  )
}

const styles = StyleSheet.create({
  page: { flex: 1, backgroundColor: tone.background },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: spacing[3],
    paddingBottom: spacing[3],
    borderBottomWidth: metrics.borderWidth,
    borderBottomColor: palette.line,
  },
  title: { flex: 1, textAlign: 'center' },
  back: {
    width: size.control,
    height: size.control,
    borderRadius: radius.full,
    justifyContent: 'center',
    alignItems: 'center',
    backgroundColor: palette.profileGuestButton,
  },
  backSpacer: { width: size.control },
  content: { gap: spacing[7], padding: spacing[6] },
  list: { gap: spacing[7] },
  game: { flexDirection: 'row', alignItems: 'center', gap: spacing[4] },
  gameIcon: {
    width: size.profileIcon,
    height: size.profileIcon,
    borderRadius: radius.button,
    backgroundColor: tone.panel,
  },
  achievementIcon: {
    width: size.achievementIcon,
    height: size.achievementIcon,
    borderRadius: radius.button,
    backgroundColor: tone.panel,
  },
  copy: { flex: 1, gap: spacing[1] },
  openHit: { minHeight: spacing.touchTargetMin, justifyContent: 'center' },
  open: {
    alignItems: 'center',
    justifyContent: 'center',
    minHeight: size.heroActionVisual,
    minWidth: size.featureActionWidth,
    borderRadius: radius.full,
    backgroundColor: tone.accent,
  },
  items: { borderTopWidth: metrics.borderWidth, borderTopColor: palette.line },
  row: { flexDirection: 'row', alignItems: 'center', gap: spacing[4] },
  rowCopy: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    minHeight: spacing[10],
    borderBottomWidth: metrics.borderWidth,
    borderBottomColor: palette.line,
    gap: spacing[3],
  },
})
