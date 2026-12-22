import { Image, type ImageSource } from 'expo-image'
import type { Href } from 'expo-router'
import { Pressable, ScrollView, StyleSheet, View } from 'react-native'
import { SafeAreaView } from 'react-native-safe-area-context'
import { Icon } from '@/components/ui/icon'
import { Text } from '@/components/ui/text'
import type { Game } from '@/features/data/types'
import type { DiscoveredAzcadeGame } from '@/features/install/apk-installer'
import { openGame } from '@/features/library/shared'
import { colors, metrics, radius, spacing } from '@/theme'
import { imageSource } from './catalog'
import { STAGE1_CATEGORY_LABELS } from './stage1-adapter'

const tone = colors.mobileLean
const lobby = colors.mobileLobby
const size = spacing.mobileLobby

const wordmark = require('../../assets/brand/azcade-wordmark.png')
const search = require('../../assets/brand/lobby-search.svg')
const tabs = [
  {
    label: 'Lobby',
    route: '/home',
    icon: require('../../assets/brand/lobby-tab.svg'),
    imageStyle: { width: size.navIcon, height: size.navIcon },
  },
  {
    label: 'Discover',
    route: '/categories',
    icon: require('../../assets/brand/discover-tab.svg'),
    imageStyle: { width: size.discoverIconWidth, height: size.discoverIconHeight },
  },
  {
    label: 'Library',
    route: '/library',
    icon: require('../../assets/brand/library-tab.svg'),
    imageStyle: { width: size.libraryIconWidth, height: size.libraryIconHeight },
  },
] as const

interface LocalGame {
  entry: DiscoveredAzcadeGame
  game?: Game
  packageName?: string
}

interface LobbyProps {
  offline: boolean
  loading: boolean
  failed: boolean
  launchError: boolean
  refreshing: boolean
  local: LocalGame[]
  browse: Game[]
  launch: (packageName: string) => void
  refresh: () => void
  navigate: (path: Href) => void
  navigateTab: (path: '/categories' | '/library') => void
}

function Artwork({ source, square }: { source?: ImageSource; square?: boolean }) {
  return <Image source={source} contentFit="cover" style={[styles.art, square && styles.square]} />
}

function Action({ label, onPress, busy }: { label: string; onPress?: () => void; busy?: boolean }) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityState={{ disabled: !onPress || busy, busy }}
      style={styles.action}
      disabled={!onPress || busy}
      onPress={onPress}
    >
      <Text variant="ui.pill" color={lobby.ink}>
        {label}
      </Text>
    </Pressable>
  )
}

function InstalledCard({ row, online, launch }: { row: LocalGame; online: boolean; launch: LobbyProps['launch'] }) {
  const { game, entry, packageName } = row
  const open = packageName ? () => launch(packageName) : online && game ? openGame(game) : undefined
  return (
    <View style={styles.installedCard}>
      <Artwork source={imageSource(game?.keyArt ?? game?.icon)} />
      <View style={styles.installedCaption}>
        <View style={styles.installedText}>
          <Text variant="ui.title" color={lobby.ink} numberOfLines={2}>
            {game?.name ?? entry.name ?? 'Installed game'}
          </Text>
          <Text variant="ui.caption" color={lobby.ink}>
            On this device
          </Text>
        </View>
        <Action label={packageName ? 'Open' : 'View game'} onPress={open} />
      </View>
    </View>
  )
}

function Featured({ game, returning }: { game: Game; returning: boolean }) {
  return (
    <View style={styles.section}>
      <Text variant="mobileLobby.heading" accessibilityRole="header">
        {returning ? 'Try something new' : 'Picked for you'}
      </Text>
      <Pressable accessibilityRole="button" accessibilityLabel={game.name} onPress={openGame(game)}>
        <Artwork source={imageSource(game.keyArt)} square />
      </Pressable>
      <Text variant="mobileLobby.title">{game.name}</Text>
      {!!game.maker && (
        <Text variant="ui.body" color={tone.primary}>
          by {game.maker}
        </Text>
      )}
      <Text variant="ui.body" color={tone.muted}>
        {game.description}
      </Text>
      <View style={styles.inline}>
        <Action label="View game" onPress={openGame(game)} />
      </View>
      <Text variant="ui.caption" color={tone.muted}>
        {STAGE1_CATEGORY_LABELS[game.category]}
      </Text>
    </View>
  )
}

export function LobbyScreen({
  offline,
  loading,
  failed,
  launchError,
  refreshing,
  local,
  browse,
  launch,
  refresh,
  navigate,
  navigateTab,
}: LobbyProps) {
  const [primaryLocal, ...otherLocal] = local
  const [featured, ...more] = browse
  return (
    <SafeAreaView style={styles.page}>
      <ScrollView contentContainerStyle={styles.scroll} keyboardShouldPersistTaps="handled">
        <View accessibilityRole="header" style={styles.header}>
          <Image source={wordmark} accessibilityLabel="AZCADE" contentFit="contain" style={styles.wordmark} />
          <View style={styles.controls}>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Rewards"
              style={styles.control}
              onPress={() => navigate('/rewards')}
            >
              <Icon name="paint" color={tone.primary} />
            </Pressable>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Search"
              style={styles.control}
              onPress={() => navigate('/search')}
            >
              <Image source={search} style={styles.searchIcon} contentFit="contain" />
            </Pressable>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Profile"
              style={styles.profile}
              onPress={() => navigate('/profile')}
            >
              <Icon name="me" color={tone.text} size={size.navIcon} />
            </Pressable>
          </View>
        </View>
        {primaryLocal && (
          <View style={styles.section}>
            <View style={styles.headingRow}>
              <Text variant="mobileLobby.heading" accessibilityRole="header">
                {offline ? 'Available offline' : 'Jump back in'}
              </Text>
              <Pressable accessibilityRole="link" onPress={() => navigateTab('/library')}>
                <Text variant="ui.body" color={tone.primary}>
                  Library
                </Text>
              </Pressable>
            </View>
            <InstalledCard row={primaryLocal} online={!offline} launch={launch} />
          </View>
        )}
        {offline && (
          <View style={styles.notice}>
            <Text variant="ui.caption" color={lobby.warning} accessibilityLiveRegion="polite">
              You’re offline. Installed games can still open.
            </Text>
            <Pressable
              accessibilityRole="button"
              accessibilityState={{ busy: refreshing, disabled: refreshing }}
              disabled={refreshing}
              onPress={refresh}
            >
              <Text variant="ui.caption" color={lobby.warning}>
                Retry
              </Text>
            </Pressable>
          </View>
        )}
        {launchError && (
          <Text variant="ui.body" accessibilityRole="alert">
            Could not open this game.
          </Text>
        )}
        {otherLocal.length > 0 && (
          <View style={styles.section}>
            {offline && (
              <Text variant="mobileLobby.heading" accessibilityRole="header">
                Installed games
              </Text>
            )}
            <View style={styles.tiles}>
              {otherLocal.map(({ entry, game, packageName }) => (
                <Pressable
                  key={entry.packageName ?? entry.gameId}
                  accessibilityRole="button"
                  disabled={!packageName && (!game || offline)}
                  style={styles.tile}
                  onPress={packageName ? () => launch(packageName) : game && !offline ? openGame(game) : undefined}
                >
                  <Artwork source={imageSource(game?.keyArt ?? game?.icon)} />
                  <Text variant="ui.title" numberOfLines={1}>
                    {game?.name ?? entry.name ?? 'Installed game'}
                  </Text>
                  <Text variant="ui.caption" color={tone.primary}>
                    {packageName ? 'Installed · Open' : 'Installed'}
                  </Text>
                </Pressable>
              ))}
            </View>
          </View>
        )}
        {!offline &&
          (failed ? (
            <View style={styles.section}>
              <Text variant="mobileLobby.heading" accessibilityRole="alert">
                Could not load the Store
              </Text>
              <Action label="Try again" onPress={refresh} busy={refreshing} />
            </View>
          ) : loading ? (
            <Text variant="ui.body" accessibilityLiveRegion="polite">
              Loading games…
            </Text>
          ) : featured ? (
            <Featured game={featured} returning={!!primaryLocal} />
          ) : (
            !primaryLocal && (
              <View style={styles.section}>
                <Text variant="mobileLobby.heading">No games published yet</Text>
                <Action label="Refresh" onPress={refresh} busy={refreshing} />
              </View>
            )
          ))}
        {!offline && more.length > 0 && (
          <View style={styles.section}>
            <Text variant="mobileLobby.heading" accessibilityRole="header">
              Explore games
            </Text>
            {more.map((game) => (
              <Pressable key={game.id} style={styles.pick} accessibilityRole="button" onPress={openGame(game)}>
                <Image source={imageSource(game.keyArt ?? game.icon)} style={styles.pickImage} contentFit="cover" />
                <View style={styles.installedText}>
                  <Text variant="ui.title" numberOfLines={2}>
                    {game.name}
                  </Text>
                  {!!game.maker && (
                    <Text variant="ui.caption" color={tone.muted}>
                      {game.maker}
                    </Text>
                  )}
                </View>
              </Pressable>
            ))}
          </View>
        )}
      </ScrollView>
      <View accessibilityRole="tablist" style={styles.nav}>
        {tabs.map((tab) => {
          const active = tab.route === '/home'
          return (
            <Pressable
              key={tab.route}
              accessibilityRole="tab"
              accessibilityState={{ selected: active }}
              onPress={() => {
                if (tab.route !== '/home') navigateTab(tab.route)
              }}
              style={styles.tab}
            >
              {active && <View style={styles.indicator} />}
              <View style={styles.tabIcon}>
                <Image source={tab.icon} style={tab.imageStyle} contentFit="contain" />
              </View>
              <Text variant="mobileLobby.tab" color={active ? tone.text : tone.muted}>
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
  page: { flex: 1, backgroundColor: tone.background },
  scroll: {
    paddingHorizontal: spacing[6],
    paddingBottom: size.panelSpace,
    paddingTop: spacing[2],
    gap: size.panelSpace,
  },
  header: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: -spacing[4] },
  wordmark: { width: size.logoWidth, height: size.logoHeight },
  controls: { flexDirection: 'row', alignItems: 'center', gap: spacing[1] },
  control: { width: size.control, height: spacing.touchTargetMin, justifyContent: 'center', alignItems: 'center' },
  profile: {
    width: spacing.touchTargetMin,
    height: spacing.touchTargetMin,
    borderRadius: radius.full,
    justifyContent: 'center',
    alignItems: 'center',
    backgroundImage: [
      {
        type: 'linear-gradient',
        direction: 'to bottom right',
        colorStops: [{ color: tone.accent }, { color: lobby.profileEnd }],
      },
    ],
  },
  searchIcon: { width: size.searchIcon, height: size.searchIcon },
  section: { gap: spacing[4] },
  headingRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    flexWrap: 'wrap',
    gap: spacing[3],
  },
  art: { aspectRatio: 16 / 9, width: '100%', backgroundColor: tone.panel, borderRadius: radius.mobileLobby.card },
  square: { aspectRatio: 1 },
  installedCard: { backgroundColor: lobby.paper, borderRadius: radius.mobileLobby.card, overflow: 'hidden' },
  installedCaption: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: spacing[3],
    paddingStart: size.artInset,
  },
  installedText: { flex: 1, paddingVertical: spacing[3] },
  action: {
    minHeight: spacing.touchTargetMin,
    backgroundColor: tone.accent,
    borderRadius: radius.full,
    justifyContent: 'center',
    alignItems: 'center',
    paddingHorizontal: spacing[5],
  },
  inline: { flexDirection: 'row' },
  notice: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    justifyContent: 'space-between',
    gap: spacing[3],
    padding: size.artInset,
    borderRadius: radius.mobileLobby.card,
    backgroundColor: lobby.warningBg,
  },
  tiles: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing[4] },
  tile: { width: '48%', gap: spacing[1] },
  pick: {
    flexDirection: 'row',
    alignItems: 'center',
    borderBottomWidth: metrics.borderWidth,
    borderBottomColor: lobby.line,
    paddingVertical: spacing[2],
    gap: spacing[4],
  },
  pickImage: { width: '30%', aspectRatio: 4 / 3, borderRadius: radius.mobileLobby.card, backgroundColor: tone.panel },
  nav: {
    flexDirection: 'row',
    backgroundColor: tone.panel,
    borderTopColor: lobby.line,
    borderTopWidth: metrics.borderWidth,
  },
  tab: { flex: 1, height: size.navHeight, alignItems: 'center', justifyContent: 'center', gap: spacing[1] },
  tabIcon: { width: size.navIcon, height: size.navIcon, alignItems: 'center', justifyContent: 'center' },
  indicator: {
    position: 'absolute',
    top: 0,
    width: size.navIndicator,
    height: size.navBar,
    borderBottomLeftRadius: size.navBar,
    borderBottomRightRadius: size.navBar,
    backgroundColor: tone.accent,
  },
})
