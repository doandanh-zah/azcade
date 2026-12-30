import { Image } from 'expo-image'
import { useState } from 'react'
import { Pressable, StyleSheet, View } from 'react-native'
import { useSeekerWallet } from '@/components/seeker-wallet-provider'
import { Text } from '@/components/ui/text'
import { useSessionInvalidation, useSignedIn } from '@/features/auth/session'
import { TBD, type Category, type Game } from '@/features/data/types'
import { InstallPermissionSheet } from '@/features/install/install-permission-sheet'
import { InstallSignIn } from '@/features/install/install-sign-in'
import { useGameInstall } from '@/features/install/use-apk-install'
import { openGame } from '@/features/library/shared'
import { cardMetrics, colors, metrics, radius, spacing } from '@/theme'
import { browseIcons } from './browse-icons'
import { imageSource } from './catalog'

export const browseTone = colors.mobileLean
const lobbyTone = colors.mobileLobby
const lobbySpacing = spacing.mobileLobby

export function BrowseGlyph({ name }: { name: keyof typeof browseIcons }) {
  const { source, width, height } = browseIcons[name]
  // Preserve the artwork on category tiles and the two distinct paints in the active tab.
  const active = name === 'tab-discover'
  const tintColor = name.startsWith('tab-') ? browseTone.muted : browseTone.text
  return (
    <Image
      source={source}
      svgVariables={active ? { '--active': browseTone.accent, '--cutout': browseTone.background } : undefined}
      tintColor={active || name.startsWith('grid-') ? undefined : tintColor}
      contentFit="contain"
      style={{ width, height }}
    />
  )
}

export function CategoryGrid({ categories, select }: { categories: Category[]; select: (id: Category['id']) => void }) {
  return (
    <View style={styles.tiles}>
      {categories.map((category, index) =>
        index % 2 === 0 ? (
          <View style={styles.tileRow} key={category.id}>
            {categories.slice(index, index + 2).map(({ id, name }) => (
              <Pressable
                accessibilityRole="button"
                key={id}
                onPress={() => select(id)}
                style={[styles.tile, { backgroundColor: lobbyTone.tiles[id] }]}
              >
                <View pointerEvents="none" style={styles.tileArt}>
                  <BrowseGlyph name={`grid-${id}`} />
                </View>
                <Text variant="mobileLobby.category" color={lobbyTone.tileInk} adjustsFontSizeToFit numberOfLines={1}>
                  {name}
                </Text>
              </Pressable>
            ))}
          </View>
        ) : null,
      )}
    </View>
  )
}

type BrowseFormat = 'all' | 'inApp' | 'install'
type BrowseQuickSearch = 'One hand' | 'Offline' | 'Short runs'

const formats = [
  { key: 'all', label: 'All' },
  { key: 'inApp', label: 'Play in AZCADE', icon: 'format-play' },
  { key: 'install', label: 'Install', icon: 'format-install' },
] as const

// The two alternate formats and quick links require catalog capability data.
// This component can render supported states when a caller supplies an action.
export function BrowseFormats({
  selected = 'all',
  select,
  quickSearch = false,
  search,
}: {
  selected?: BrowseFormat
  select?: (format: BrowseFormat) => void
  quickSearch?: boolean
  search?: (query: BrowseQuickSearch) => void
}) {
  return (
    <>
      <View style={styles.formats} accessibilityRole="tablist">
        {formats.map((format) => {
          const active = selected === format.key
          const unavailable = !active && !select
          return (
            <Pressable
              key={format.key}
              style={[styles.format, active && styles.activeFormat]}
              accessibilityRole="tab"
              accessibilityLabel={unavailable ? `${format.label}, unavailable` : format.label}
              accessibilityState={{ selected: active, disabled: unavailable }}
              disabled={unavailable}
              onPress={() => select?.(format.key)}
            >
              {'icon' in format && <BrowseGlyph name={format.icon} />}
              <Text
                variant={active ? 'ui.eyebrow' : 'ui.caption'}
                color={unavailable ? browseTone.muted : browseTone.text}
              >
                {format.label}
              </Text>
            </Pressable>
          )
        })}
      </View>
      {quickSearch && (
        <View style={styles.quickRow}>
          {(['One hand', 'Offline', 'Short runs'] as const).map((label) => (
            <Pressable
              key={label}
              accessibilityRole="button"
              accessibilityLabel={search ? label : `${label}, unavailable`}
              accessibilityState={{ disabled: !search }}
              disabled={!search}
              onPress={() => search?.(label)}
              style={styles.quick}
            >
              <Text variant="ui.caption" color={search ? browseTone.primary : browseTone.muted}>
                {label}
              </Text>
            </Pressable>
          ))}
        </View>
      )}
    </>
  )
}

export function DiscoverCollection({ title, subtitle, games }: { title?: string; subtitle?: string; games: Game[] }) {
  const [feature, ...rest] = games
  if (!feature) return null
  return (
    <View style={browseStyles.section}>
      {(title || subtitle) && (
        <View>
          {title && (
            <Text accessibilityRole="header" variant="mobileLobby.title" color={browseTone.text}>
              {title}
            </Text>
          )}
          {subtitle && (
            <Text variant="ui.body" color={browseTone.muted}>
              {subtitle}
            </Text>
          )}
        </View>
      )}
      <DiscoverGame game={feature} feature />
      {rest.map((game) => (
        <DiscoverGame key={game.id} game={game} />
      ))}
    </View>
  )
}

export function DiscoverGame({ game, feature = false }: { game: Game; feature?: boolean }) {
  const cover = imageSource(game.keyArt ?? game.screenshots[0] ?? game.icon)
  return (
    <Pressable
      accessibilityRole="link"
      accessibilityLabel={game.name}
      onPress={openGame(game)}
      style={feature ? styles.card : styles.discoverRow}
    >
      {cover && <Image source={cover} style={feature ? styles.cover : styles.discoverThumbnail} contentFit="cover" />}
      {feature && <View pointerEvents="none" style={styles.fade} />}
      <View style={feature ? styles.caption : styles.copy}>
        <Text variant="ui.title" color={browseTone.text}>
          {game.name}
        </Text>
        {!!game.maker && game.maker !== TBD && (
          <Text variant="ui.caption" color={browseTone.muted}>
            by {game.maker}
          </Text>
        )}
        <Text variant="ui.body" color={browseTone.text} numberOfLines={2}>
          {game.description}
        </Text>
      </View>
    </Pressable>
  )
}

const prototypeQueries = [
  'play in AZCADE, no install',
  'one hand games',
  'cozy puzzle',
  'landscape racing',
  'offline play',
] as const

/** The Figma query block stays out of live Search until supported by catalog metadata. */
export function SearchQuickSuggestions({ select }: { select?: (query: string) => void }) {
  return (
    <View>
      <Text variant="mobileLobby.heading" accessibilityRole="header" color={browseTone.text}>
        Discover
      </Text>
      {prototypeQueries.map((query) => (
        <Pressable
          accessibilityRole="link"
          accessibilityState={{ disabled: !select }}
          disabled={!select}
          key={query}
          onPress={() => select?.(query)}
          style={[styles.suggestion, browseStyles.divider]}
        >
          <BrowseGlyph name="search" />
          <Text variant="ui.body" color={browseTone.primary}>
            {query}
          </Text>
        </Pressable>
      ))}
    </View>
  )
}

export interface SearchResultPresentation {
  offline?: boolean
  tags?: string[]
  progress?: { elapsed: string; completed: number; total: number; open: () => void }
}

function SearchProgress({ progress }: { progress: NonNullable<SearchResultPresentation['progress']> }) {
  const width = Math.min(100, Math.max(0, (progress.completed / Math.max(1, progress.total)) * 100))
  return (
    <Pressable accessibilityRole="link" style={styles.progress} onPress={progress.open}>
      <BrowseGlyph name="progress-award" />
      <View style={styles.copy}>
        <Text variant="ui.bodyStrong" color={browseTone.text}>
          Your progress
        </Text>
        <View style={styles.progressStat}>
          <Text variant="ui.caption" color={browseTone.muted}>
            {progress.elapsed}
          </Text>
          <View style={styles.track}>
            <View style={[styles.trackFill, { width: `${width}%` }]} />
          </View>
          <Text variant="ui.caption" color={browseTone.muted}>
            {progress.completed} of {progress.total}
          </Text>
        </View>
      </View>
      <BrowseGlyph name="progress-chevron" />
    </Pressable>
  )
}

export function SearchOtherFormat({ game, showAll }: { game: Game; showAll: () => void }) {
  const cover = imageSource(game.keyArt ?? game.screenshots[0])
  return (
    <View style={styles.otherFormat}>
      {cover && <Image source={cover} style={styles.otherArt} contentFit="cover" />}
      <Text variant="mobileLobby.heading" color={browseTone.text}>
        Install to play
      </Text>
      <Text variant="ui.body" color={browseTone.muted}>
        {game.name} needs a download.
      </Text>
      <Pressable accessibilityRole="button" style={styles.showAll} onPress={showAll}>
        <Text variant="ui.title" color={browseTone.text}>
          Show All Formats
        </Text>
      </Pressable>
    </View>
  )
}

export function BrowseGame({
  game,
  result = false,
  presentation,
}: {
  game: Game
  result?: boolean
  presentation?: SearchResultPresentation
}) {
  const signedIn = useSignedIn()
  const { account } = useSeekerWallet()
  const invalidateSession = useSessionInvalidation()
  const installer = useGameInstall(game, signedIn, account?.address, invalidateSession)
  const [launchError, setLaunchError] = useState(false)
  const openDetail = openGame(game)
  const cover = imageSource(game.keyArt ?? game.screenshots[0])
  const pendingAction =
    installer.stage === 'downloading'
      ? 'Downloading'
      : installer.stage === 'verifying'
        ? 'Verifying'
        : installer.stage === 'installing'
          ? 'Installing'
          : undefined
  const installing = !installer.installed && (game.price.kind === 'free' || game.owned)
  const action = pendingAction ?? (installer.installed ? 'Open' : installing ? 'Install' : 'View')
  const busy = installer.checkingSession || !!pendingAction

  const press = async () => {
    setLaunchError(false)
    if (installer.installed) {
      try {
        setLaunchError(!(await installer.launch()))
      } catch {
        setLaunchError(true)
      }
    } else if (installing) {
      await installer.install()
    } else {
      openDetail()
    }
  }
  return (
    <View accessibilityLabel={`${game.name}, ${game.description}`} style={styles.row}>
      <View style={styles.rowContent}>
        <Pressable
          accessibilityRole="link"
          accessibilityLabel={`Details for ${game.name}`}
          onPress={openDetail}
          style={styles.titleGroup}
        >
          <Image
            source={imageSource(game.icon)}
            style={[styles.gameIcon, result && styles.resultIcon]}
            contentFit="cover"
          />
          <View style={styles.copy}>
            <Text variant="ui.title" color={browseTone.text} numberOfLines={1}>
              {game.name}
            </Text>
            <Text variant="ui.caption" color={browseTone.muted} numberOfLines={1}>
              {game.description}
            </Text>
          </View>
        </Pressable>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={`${action} ${game.name}`}
          accessibilityState={{ busy, disabled: busy }}
          disabled={busy}
          onPress={() => void press()}
          style={[styles.action, installer.installed && styles.openAction]}
        >
          <Text variant="ui.bodyStrong" color={browseTone.text}>
            {action}
          </Text>
        </Pressable>
      </View>
      {result && cover && (
        <Pressable accessibilityRole="link" accessibilityLabel={`Preview for ${game.name}`} onPress={openDetail}>
          <Image source={cover} style={styles.preview} contentFit="cover" />
          {presentation?.offline && (
            <Text variant="ui.caption" color={colors.status.success} style={styles.offlineLabel}>
              Plays offline
            </Text>
          )}
        </Pressable>
      )}
      {result && !!presentation?.tags?.length && (
        <View style={styles.progressStat}>
          {presentation.tags.map((tag) => (
            <Text key={tag} variant="ui.caption" color={browseTone.text} style={styles.resultTag}>
              {tag}
            </Text>
          ))}
        </View>
      )}
      {result && presentation?.progress && <SearchProgress progress={presentation.progress} />}
      {(installer.errorMessage || launchError) && (
        <Text variant="ui.caption" accessibilityRole="alert" color={colors.status.error}>
          {launchError ? 'Could not open this game.' : installer.errorMessage}
        </Text>
      )}
      {installer.needsSignIn && (
        <InstallSignIn
          onClose={installer.dismissSignIn}
          onAuthenticated={() => {
            installer.dismissSignIn()
            openDetail()
          }}
        />
      )}
      {installer.stage === 'permissionRequired' && (
        <InstallPermissionSheet
          visible
          gameName={game.name}
          onOpenSettings={() => void installer.openInstallPermissionSettings()}
          onContinue={() => void installer.install()}
          onDismiss={installer.dismissPermissionGuide}
        />
      )}
    </View>
  )
}

const styles = StyleSheet.create({
  suggestion: { flexDirection: 'row', alignItems: 'center', gap: spacing[4], minHeight: spacing.touchTargetMin },
  tiles: { gap: lobbySpacing.categoryGap },
  tileRow: { flexDirection: 'row', gap: lobbySpacing.categoryGap },
  tile: {
    flex: 1,
    overflow: 'hidden',
    minHeight: lobbySpacing.categoryTile,
    padding: spacing[4],
    justifyContent: 'flex-end',
    borderRadius: radius.mobileLobby.categoryTile,
  },
  tileArt: { ...StyleSheet.absoluteFill, alignItems: 'center' },
  formats: {
    flexDirection: 'row',
    backgroundColor: lobbyTone.formatSurface,
    borderRadius: radius.mobileLobby.format,
    padding: spacing[1],
  },
  format: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: spacing[2],
    minHeight: lobbySpacing.formatHeight,
    borderRadius: radius.mobileLobby.formatActive,
  },
  activeFormat: { backgroundColor: browseTone.raised },
  quickRow: { flexDirection: 'row', gap: spacing[3] },
  quick: {
    flex: 1,
    minHeight: lobbySpacing.quickSearchHeight,
    borderWidth: metrics.borderWidth,
    borderColor: lobbyTone.line,
    borderRadius: radius.mobileLobby.quickSearch,
    alignItems: 'center',
    justifyContent: 'center',
  },
  row: { gap: spacing[3] },
  rowContent: { flexDirection: 'row', alignItems: 'center', gap: spacing[4], paddingVertical: spacing[3] },
  titleGroup: { flex: 1, flexDirection: 'row', alignItems: 'center', gap: spacing[4] },
  gameIcon: {
    width: cardMetrics.rowIcon,
    height: cardMetrics.rowIcon,
    borderRadius: radius.card,
    backgroundColor: browseTone.panel,
  },
  copy: { flex: 1, gap: spacing[1] },
  action: {
    backgroundColor: browseTone.selection,
    minHeight: lobbySpacing.searchActionHeight,
    justifyContent: 'center',
    paddingHorizontal: spacing[5],
    borderRadius: radius.full,
  },
  resultIcon: {
    width: lobbySpacing.resultIcon,
    height: lobbySpacing.resultIcon,
    borderRadius: radius.mobileLobby.resultIcon,
  },
  otherFormat: { marginTop: lobbySpacing.otherFormatTop, gap: spacing[3], alignItems: 'center' },
  otherArt: {
    width: lobbySpacing.otherFormatWidth,
    maxWidth: '100%',
    aspectRatio: 16 / 9,
    borderRadius: radius.mobileLobby.categoryTile,
  },
  showAll: {
    marginTop: spacing[4],
    backgroundColor: browseTone.raised,
    borderRadius: radius.full,
    minHeight: spacing.touchTargetMin,
    justifyContent: 'center',
    paddingHorizontal: spacing[6],
  },
  offlineLabel: { position: 'absolute', left: spacing[4], top: spacing[3] },
  resultTag: {
    borderRadius: radius.full,
    borderColor: lobbyTone.line,
    borderWidth: metrics.borderWidth,
    backgroundColor: lobbyTone.formatSurface,
    paddingHorizontal: spacing[4],
    paddingVertical: spacing[3],
  },
  progress: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing[4],
    backgroundColor: lobbyTone.formatSurface,
    borderRadius: radius.card,
    padding: spacing[4],
  },
  progressStat: { flexDirection: 'row', alignItems: 'center', gap: spacing[3], flexWrap: 'wrap' },
  track: {
    flex: 1,
    height: spacing[2],
    borderRadius: radius.full,
    backgroundColor: lobbyTone.line,
    overflow: 'hidden',
  },
  trackFill: { height: '100%', backgroundColor: colors.status.warning },
  openAction: { backgroundColor: browseTone.accent },
  card: {
    backgroundColor: lobbyTone.discoverArtwork,
    minHeight: lobbySpacing.discoverCardHeight,
    borderRadius: radius.card,
    overflow: 'hidden',
    justifyContent: 'flex-end',
  },
  cover: { position: 'absolute', top: spacing[0], width: '100%', aspectRatio: 16 / 9 },
  fade: {
    position: 'absolute',
    left: spacing[0],
    right: spacing[0],
    bottom: spacing[0],
    height: lobbySpacing.discoverFadeHeight,
    backgroundImage: [
      {
        type: 'linear-gradient',
        direction: 'to bottom',
        colorStops: [
          { color: lobbyTone.discoverFadeStart, positions: ['0%'] },
          { color: lobbyTone.discoverFadeMid, positions: ['38%'] },
          { color: lobbyTone.discoverArtwork, positions: ['74%', '100%'] },
        ],
      },
    ],
  },
  caption: { gap: spacing[1], padding: spacing[4] },
  discoverRow: { flexDirection: 'row', gap: spacing[4], alignItems: 'center' },
  discoverThumbnail: { width: '40%', aspectRatio: 4 / 3, borderRadius: radius.button },
  preview: { width: '100%', aspectRatio: 16 / 9, borderRadius: radius.button, backgroundColor: browseTone.panel },
})

export const browseStyles = StyleSheet.create({
  page: { flex: 1, backgroundColor: browseTone.background },
  content: { paddingHorizontal: spacing[6], paddingBottom: spacing[7], gap: spacing[5] },
  section: { gap: spacing[4] },
  divider: { borderBottomWidth: metrics.borderWidth, borderBottomColor: lobbyTone.line },
  hit: {
    minWidth: spacing.touchTargetMin,
    minHeight: spacing.touchTargetMin,
    justifyContent: 'center',
    alignItems: 'center',
  },
})
