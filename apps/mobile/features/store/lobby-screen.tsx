import { Image, type ImageSource } from '@/components/ui/lobby-image'
import type { Href } from 'expo-router'
import { Pressable, RefreshControl, ScrollView, StyleSheet, View } from 'react-native'
import { SafeAreaView } from 'react-native-safe-area-context'
import { Text } from '@/components/ui/text'
import { TBD, type Game } from '@/features/data/types'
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
const play = require('../../assets/brand/lobby-play.svg')
const previewIcon = require('../../assets/brand/lobby-preview.svg')
const watchIcon = require('../../assets/brand/lobby-watch.svg')
const storyArrow = require('../../assets/brand/lobby-story-link.svg')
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
  art?: Pick<Game, 'name'> & Partial<Pick<Game, 'icon' | 'keyArt'>>
  packageName?: string
}

interface FeaturePresentation {
  action?: { label: 'Play' | 'Install'; run: () => void }
  preview?: { label: string; watch: () => void }
  detail?: string
  guestPlay?: () => void
}

interface LobbyPresentation {
  featured?: FeaturePresentation
  weekendPicks?: { game: Game; quote?: string }[]
  story?: {
    eyebrow: string
    title: string
    description: string
    artwork: ImageSource
    open: () => void
  }
}

interface LobbyProps {
  offline: boolean
  loading: boolean
  failed: boolean
  curationFailed?: boolean
  launchError: boolean
  refreshing: boolean
  local: LocalGame[]
  recentlyPlayed: LocalGame[]
  profileInitial?: string
  browse: Game[]
  presentation?: LobbyPresentation
  launch: (packageName: string) => void
  refresh: () => void
  navigate: (path: Href) => void
  navigateTab: (path: '/categories' | '/library') => void
}

function Artwork({ source, square }: { source?: ImageSource; square?: boolean }) {
  return <Image source={source} contentFit="cover" style={[styles.art, square && styles.square]} />
}

function InstalledCard({ row, online, launch }: { row: LocalGame; online: boolean; launch: LobbyProps['launch'] }) {
  const { game, entry, art = game, packageName } = row
  const details = online && game ? openGame(game) : undefined
  const label = online ? 'Play' : 'Open'
  return (
    <View style={styles.installedCard}>
      {details ? (
        <Pressable accessibilityRole="link" accessibilityLabel={game?.name} onPress={details}>
          <Artwork source={imageSource(art?.keyArt ?? art?.icon)} />
        </Pressable>
      ) : (
        <Artwork source={imageSource(art?.keyArt ?? art?.icon)} />
      )}
      <View pointerEvents="none" style={styles.heroFade} />
      <View pointerEvents="box-none" style={styles.heroOverlay}>
        <Pressable
          accessibilityRole={details ? 'link' : undefined}
          disabled={!details}
          onPress={details}
          style={styles.heroText}
        >
          <Text variant="mobileLobby.heroName" color={lobby.heroTitle} numberOfLines={1}>
            {art?.name ?? entry.name ?? entry.gameId ?? packageName ?? 'Installed game'}
          </Text>
          <Text variant="mobileLobby.heroMeta" color={lobby.heroMeta}>
            Installed
          </Text>
        </Pressable>
        {packageName && (
          <Pressable accessibilityRole="button" onPress={() => launch(packageName)} style={styles.heroHit}>
            <View style={styles.heroAction}>
              <Text variant="mobileLobby.cardAction" color={lobby.heroActionInk}>
                {label}
              </Text>
            </View>
          </Pressable>
        )}
      </View>
    </View>
  )
}

function LocalTiles({ rows, offline, launch }: { rows: LocalGame[]; offline: boolean; launch: LobbyProps['launch'] }) {
  return (
    <View style={styles.tiles}>
      {rows.map(({ entry, game, art = game, packageName }) => {
        const title = art?.name ?? entry.name ?? entry.gameId ?? packageName ?? 'Installed game'
        const onPress = packageName ? () => launch(packageName) : game && !offline ? openGame(game) : undefined
        return (
          <Pressable
            key={entry.packageName ?? entry.gameId}
            accessibilityRole="button"
            accessibilityLabel={packageName ? `Open ${title}` : title}
            disabled={!onPress}
            style={styles.tile}
            onPress={onPress}
          >
            <Image source={imageSource(art?.keyArt ?? art?.icon)} contentFit="cover" style={styles.tileArt} />
            <View style={styles.tileCaption}>
              <Text
                variant={offline ? 'ui.title' : 'mobileLobby.smallTitle'}
                numberOfLines={1}
                style={styles.tileTitle}
              >
                {title}
              </Text>
              {packageName && !offline && (
                <View style={styles.tileAction}>
                  <Image source={play} tintColor={tone.text} contentFit="contain" style={styles.tilePlay} />
                </View>
              )}
            </View>
            {offline && packageName && (
              <Text variant="ui.caption" color={tone.primary}>
                Installed · Open
              </Text>
            )}
          </Pressable>
        )
      })}
    </View>
  )
}

function Featured({
  game,
  returning,
  presentation,
}: {
  game: Game
  returning: boolean
  presentation?: FeaturePresentation
}) {
  const { action, preview, detail, guestPlay } = presentation ?? {}
  return (
    <View style={[styles.section, returning && styles.featureSplit]}>
      <Text variant="mobileLobby.heading" accessibilityRole="header">
        {returning ? 'Try something new' : 'Picked for you'}
      </Text>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={preview?.label ?? game.name}
        onPress={preview?.watch ?? openGame(game)}
      >
        <Artwork source={imageSource(game.keyArt)} square />
        {preview && (
          <View pointerEvents="none" style={styles.previewPosition}>
            <View style={styles.previewCircle}>
              <Image source={previewIcon} tintColor={tone.text} style={styles.previewIcon} contentFit="contain" />
            </View>
          </View>
        )}
      </Pressable>
      <Pressable accessibilityRole="link" onPress={openGame(game)}>
        <Text variant="mobileLobby.title">{game.name}</Text>
        {!!game.maker && game.maker !== TBD && (
          <Text variant="mobileLobby.featureSubhead" color={tone.primary}>
            by {game.maker}
          </Text>
        )}
      </Pressable>
      <Text variant="mobileLobby.search" color={tone.muted}>
        {game.description}
      </Text>
      {(action || preview) && (
        <View style={styles.inline}>
          {action && (
            <Pressable style={styles.heroHit} accessibilityRole="button" onPress={action.run}>
              <View style={styles.featureAction}>
                <Text variant="mobileLobby.cardAction" color={tone.text}>
                  {action.label}
                </Text>
              </View>
            </Pressable>
          )}
          {preview && (
            <Pressable style={styles.heroHit} accessibilityRole="button" onPress={preview.watch}>
              <View style={styles.watch}>
                <Image source={watchIcon} tintColor={tone.text} style={styles.watchIcon} contentFit="contain" />
                <Text variant="mobileLobby.watch">{preview.label}</Text>
              </View>
            </Pressable>
          )}
        </View>
      )}
      <Text variant="ui.caption" color={tone.muted}>
        {detail ?? STAGE1_CATEGORY_LABELS[game.category]}
      </Text>
      {guestPlay && (
        <Pressable accessibilityRole="link" onPress={guestPlay}>
          <Text variant="ui.caption" color={tone.primary}>
            Play without a wallet
          </Text>
        </Pressable>
      )}
    </View>
  )
}

function WeekendPicks({ picks }: { picks: NonNullable<LobbyPresentation['weekendPicks']> }) {
  return (
    <View style={[styles.section, styles.featureSplit]}>
      <Text variant="mobileLobby.heading" accessibilityRole="header">
        Weekend picks
      </Text>
      {picks.map(({ game, quote }) => (
        <Pressable key={game.id} accessibilityRole="button" style={styles.pick} onPress={openGame(game)}>
          <Image source={imageSource(game.keyArt ?? game.icon)} style={styles.pickImage} contentFit="cover" />
          <View style={styles.pickCopy}>
            <Text variant="ui.title" numberOfLines={2}>
              {game.name}
            </Text>
            {!!game.maker && game.maker !== TBD && (
              <Text variant="ui.caption" color={tone.muted}>
                by {game.maker}
              </Text>
            )}
            {!!quote && <Text variant="ui.body">{quote}</Text>}
          </View>
        </Pressable>
      ))}
    </View>
  )
}

function StudioStory({ story }: { story: NonNullable<LobbyPresentation['story']> }) {
  return (
    <View style={[styles.section, styles.featureSplit]}>
      <Text variant="mobileLobby.heading" accessibilityRole="header">
        {story.eyebrow}
      </Text>
      <Pressable accessibilityRole="link" onPress={story.open} style={styles.story}>
        <Image source={story.artwork} style={styles.storyArt} contentFit="cover" />
        <View style={styles.storyCopy}>
          <Text variant="mobileLobby.heading">{story.title}</Text>
          {!!story.description && (
            <Text variant="mobileLobby.search" color={tone.muted}>
              {story.description}
            </Text>
          )}
          <View style={styles.storyLink}>
            <Text variant="ui.body" color={tone.primary}>
              See the game
            </Text>
            <Image source={storyArrow} tintColor={tone.text} style={styles.storyArrow} contentFit="contain" />
          </View>
        </View>
      </Pressable>
    </View>
  )
}

export function LobbyScreen({
  offline,
  loading,
  failed,
  curationFailed,
  launchError,
  refreshing,
  local,
  recentlyPlayed,
  profileInitial,
  browse,
  presentation,
  launch,
  refresh,
  navigate,
  navigateTab,
}: LobbyProps) {
  const [primaryLocal, ...otherLocal] = local
  const offlineExtras = otherLocal.filter((row) => !recentlyPlayed.includes(row))
  const [featured] = browse
  return (
    <SafeAreaView edges={['top', 'left', 'right']} style={styles.page}>
      <ScrollView
        contentContainerStyle={styles.scroll}
        keyboardShouldPersistTaps="handled"
        refreshControl={
          <RefreshControl
            colors={[tone.accent]}
            progressBackgroundColor={tone.background}
            tintColor={tone.text}
            refreshing={refreshing}
            onRefresh={refresh}
          />
        }
      >
        <View accessibilityRole="header" style={styles.header}>
          <Image
            source={wordmark}
            tintColor={tone.text}
            accessibilityLabel="AZCADE"
            contentFit="contain"
            style={styles.wordmark}
          />
          <View style={styles.controls}>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Search"
              style={styles.control}
              onPress={() => navigate('/search')}
            >
              <Image source={search} tintColor={tone.text} style={styles.searchIcon} contentFit="contain" />
            </Pressable>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Profile"
              style={styles.profileHit}
              hitSlop={{ left: spacing[2], right: spacing[2] }}
              onPress={() => navigate('/profile')}
            >
              <View style={styles.profile}>
                <Text variant="mobileLobby.profileInitial">{profileInitial || 'G'}</Text>
              </View>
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
            {offline && offlineExtras.length > 0 && <LocalTiles rows={offlineExtras} offline launch={launch} />}
            {!offline && otherLocal.length > 0 && (
              <LocalTiles rows={otherLocal.slice(0, 2)} offline={false} launch={launch} />
            )}
          </View>
        )}
        {offline && (
          <View style={styles.notice}>
            <Text variant="ui.caption" color={lobby.warning} accessibilityLiveRegion="polite">
              You’re offline. Installed games can still open.
            </Text>
          </View>
        )}
        {launchError && (
          <Text variant="ui.body" accessibilityRole="alert">
            Could not open this game.
          </Text>
        )}
        {offline && recentlyPlayed.length > 0 && (
          <View style={styles.section}>
            <Text variant="mobileLobby.heading" accessibilityRole="header">
              Recently played
            </Text>
            <LocalTiles rows={recentlyPlayed} offline launch={launch} />
          </View>
        )}
        {!offline &&
          (failed ? (
            <View style={styles.section}>
              <Text variant="mobileLobby.heading" accessibilityRole="alert">
                Could not load the Store
              </Text>
            </View>
          ) : loading ? (
            <Text variant="ui.body" accessibilityLiveRegion="polite">
              Loading games…
            </Text>
          ) : featured ? (
            <Featured game={featured} returning={!!primaryLocal} presentation={presentation?.featured} />
          ) : (
            !primaryLocal && (
              <View style={styles.section}>
                <Text variant="mobileLobby.heading">No games published yet</Text>
              </View>
            )
          ))}
        {!offline && curationFailed && (
          <Text variant="ui.caption" accessibilityRole="alert">
            Could not load curated games. Pull to refresh.
          </Text>
        )}
        {!offline && !primaryLocal && !!presentation?.weekendPicks?.length && (
          <WeekendPicks picks={presentation.weekendPicks} />
        )}
        {!offline && presentation?.story && <StudioStory story={presentation.story} />}
      </ScrollView>
      <SafeAreaView edges={['bottom']} style={styles.navSurface}>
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
                  <Image
                    source={tab.icon}
                    svgVariables={active ? { '--active': tone.accent, '--cutout': tone.background } : undefined}
                    tintColor={active ? undefined : tone.muted}
                    style={tab.imageStyle}
                    contentFit="contain"
                  />
                </View>
                <Text variant="mobileLobby.tab" color={active ? tone.text : tone.muted}>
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
  page: { flex: 1, backgroundColor: tone.background },
  scroll: {
    paddingHorizontal: spacing[6],
    paddingBottom: size.panelSpace,
    paddingTop: size.headerOffset,
    gap: size.panelSpace,
  },
  header: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: -spacing[3] },
  wordmark: { width: size.logoWidth, height: size.logoHeight },
  controls: { flexDirection: 'row', alignItems: 'center', gap: size.headerGap },
  control: { width: size.control, height: spacing.touchTargetMin, justifyContent: 'center', alignItems: 'center' },
  profileHit: { height: spacing.touchTargetMin, justifyContent: 'center' },
  profile: {
    width: size.profile,
    height: size.profile,
    borderRadius: radius.full,
    justifyContent: 'center',
    alignItems: 'center',
    backgroundImage: [
      {
        type: 'linear-gradient',
        direction: '140deg',
        colorStops: [
          { color: tone.accent, positions: ['3.6706%'] },
          { color: lobby.profileEnd, positions: ['96.329%'] },
        ],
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
  installedCard: {
    backgroundColor: lobby.heroBackground,
    borderRadius: radius.mobileLobby.hero,
    overflow: 'hidden',
  },
  heroFade: {
    position: 'absolute',
    left: 0,
    right: 0,
    bottom: 0,
    height: '49%',
    backgroundImage: [
      {
        type: 'linear-gradient',
        direction: 'to bottom',
        colorStops: [
          { color: lobby.heroFadeStart },
          { color: lobby.heroFadeMid, positions: ['58%'] },
          { color: lobby.heroFadeEnd },
        ],
      },
    ],
  },
  heroOverlay: {
    position: 'absolute',
    left: size.heroInset,
    right: size.artInset,
    bottom: size.heroBottom,
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing[3],
  },
  heroText: { flex: 1, gap: size.heroOverlayGap },
  heroHit: { minWidth: size.heroActionWidth, minHeight: size.actionHitArea, justifyContent: 'center' },
  heroAction: {
    minHeight: size.heroActionVisual,
    paddingHorizontal: spacing[3],
    backgroundColor: lobby.heroAction,
    borderRadius: radius.full,
    alignItems: 'center',
    justifyContent: 'center',
  },
  inline: { flexDirection: 'row', gap: spacing[3], flexWrap: 'wrap' },
  featureAction: {
    minWidth: size.featureActionWidth,
    minHeight: size.heroActionVisual,
    paddingHorizontal: size.artInset,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: tone.accent,
    borderRadius: radius.full,
  },
  previewPosition: { ...StyleSheet.absoluteFill, alignItems: 'center', justifyContent: 'center' },
  previewCircle: {
    width: size.previewCircle,
    height: size.previewCircle,
    borderRadius: radius.full,
    backgroundColor: lobby.trailerOverlay,
    alignItems: 'center',
    justifyContent: 'center',
  },
  previewIcon: { width: size.previewIcon, height: size.previewIcon },
  watch: {
    minHeight: size.heroActionVisual,
    paddingHorizontal: size.artInset,
    borderRadius: radius.full,
    backgroundColor: lobby.trailerButton,
    flexDirection: 'row',
    gap: size.headerGap,
    alignItems: 'center',
    justifyContent: 'center',
  },
  watchIcon: { width: size.watchIcon, height: size.watchIcon },
  pick: {
    flexDirection: 'row',
    gap: spacing[4],
    borderBottomColor: lobby.line,
    borderBottomWidth: metrics.borderWidth,
    paddingBottom: spacing[3],
  },
  pickImage: { width: '30%', aspectRatio: 4 / 3, borderRadius: radius.button, backgroundColor: tone.panel },
  pickCopy: { flex: 1, gap: spacing[1] },
  story: { backgroundColor: tone.raised, borderRadius: radius.mobileLobby.card, overflow: 'hidden' },
  storyArt: { width: '100%', aspectRatio: 8 / 5, backgroundColor: tone.panel },
  storyCopy: { padding: radius.mobileLobby.card, gap: spacing[3] },
  storyLink: { flexDirection: 'row', alignItems: 'center', gap: spacing[1] },
  storyArrow: { width: size.storyLinkWidth, height: size.storyLinkHeight },
  notice: {
    marginTop: -spacing[4],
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
  tileArt: { width: '100%', aspectRatio: 8 / 5, borderRadius: radius.button, backgroundColor: tone.panel },
  tileCaption: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: spacing[2] },
  tileTitle: { flex: 1 },
  tileAction: {
    width: size.heroActionVisual,
    height: size.heroActionVisual,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: radius.full,
    backgroundColor: tone.selection,
  },
  tilePlay: { width: size.miniPlayIcon, height: size.miniPlayIcon },
  featureSplit: { borderTopWidth: metrics.borderWidth, borderTopColor: lobby.line, paddingTop: spacing[6] },
  navSurface: { backgroundColor: tone.panel, borderTopColor: lobby.line, borderTopWidth: metrics.borderWidth },
  nav: { flexDirection: 'row' },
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
