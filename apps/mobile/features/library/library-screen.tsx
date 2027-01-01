import { Image, type ImageSource } from '@/components/ui/lobby-image'
import type { Href } from 'expo-router'
import { useEffect } from 'react'
import { AccessibilityInfo, Pressable, RefreshControl, ScrollView, StyleSheet, View } from 'react-native'
import { SafeAreaView } from 'react-native-safe-area-context'
import { Icon } from '@/components/ui/icon'
import { Text } from '@/components/ui/text'
import { LAUNCH_ERROR_MESSAGE } from '@/features/install/use-open-game'
import { colors, metrics, radius, spacing } from '@/theme'

const tone = colors.mobileLean
const lobby = colors.mobileLobby
const size = spacing.mobileLobby

const glyphs = {
  landscape: [require('../../assets/library/landscape.svg'), 19.8, 11.8],
  library: [require('../../assets/library/library.svg'), 24, 24],
  lobby: [require('../../assets/browse/tab-lobby.svg'), 17.8, 19.8],
  discover: [require('../../assets/brand/discover-tab.svg'), 21.8, 13.5162],
  next: [require('../../assets/library/next.svg'), 6.13333, 10.8],
  notice: [require('../../assets/library/notice.svg'), 10.725, 10.725],
  phone: [require('../../assets/library/phone.svg'), 11.8, 19.8],
  removed: [require('../../assets/library/removed.svg'), 10.725, 10.725],
} as const

const tabs = [
  { title: 'Lobby', href: '/home', icon: 'lobby' },
  { title: 'Discover', href: '/categories', icon: 'discover' },
  { title: 'Library', href: '/library', icon: 'library' },
] as const

type Tab = 'azcade' | 'device'
export type LibraryLayout = 'grid' | 'list' | 'updates'
export interface LibraryItem {
  id: string
  name: string
  image?: ImageSource
  cover?: ImageSource
  meta?: string
  removed?: boolean
  hasUpdate?: boolean
  orientation?: 'portrait' | 'landscape'
  detail?: () => void
  action?: { label: 'Open' | 'Play' | 'Update'; run: () => void }
}

export interface LibraryProps {
  tab: Tab
  deviceAvailable?: boolean
  layout: LibraryLayout
  rows: LibraryItem[]
  recent?: LibraryItem[]
  updates?: LibraryItem[]
  pending?: boolean
  error?: string
  launchError?: boolean
  refresh?: () => void
  refreshing?: boolean
  profileInitial?: string
  manage?: () => void
  selectTab: (tab: Tab) => void
  selectLayout: (layout: LibraryLayout) => void
  goTo: (href: Href) => void
  goToProfile: () => void
}

function Glyph({ name }: { name: keyof typeof glyphs }) {
  const [source, width, height] = glyphs[name]
  const tintColor = name === 'library' ? tone.accent : name === 'lobby' || name === 'discover' ? tone.muted : tone.text
  return <Image source={source} tintColor={tintColor} contentFit="contain" style={{ width, height }} />
}

function Action({ label, action, quiet = false }: { label: string; action: () => void; quiet?: boolean }) {
  return (
    <Pressable accessibilityRole="button" accessibilityLabel={label} onPress={action} style={styles.actionHit}>
      <View style={[styles.action, quiet && styles.quiet]}>
        <Text variant="ui.eyebrow" color={tone.text}>
          {label}
        </Text>
      </View>
    </Pressable>
  )
}

function ItemCopy({ item }: { item: LibraryItem }) {
  return (
    <View style={styles.copy}>
      <Text variant="ui.title" color={tone.text} numberOfLines={2}>
        {item.name}
      </Text>
      {item.removed ? (
        <View style={styles.inline}>
          <Glyph name="removed" />
          <Text variant="ui.caption" color={lobby.warning}>
            No longer on AZCADE
          </Text>
        </View>
      ) : item.hasUpdate ? (
        <View style={styles.updateTag}>
          <Text variant="ui.caption" color={tone.text}>
            Update ready
          </Text>
        </View>
      ) : item.meta ? (
        <Text variant="ui.caption" color={tone.muted}>
          {item.meta}
        </Text>
      ) : null}
    </View>
  )
}

function ItemArt({ item, recent = false }: { item: LibraryItem; recent?: boolean }) {
  return item.image ? (
    <Image source={item.image} contentFit="cover" style={[styles.icon, recent && styles.recentIcon]} />
  ) : (
    <View style={styles.iconPlaceholder}>
      {item.orientation ? <Glyph name={item.orientation === 'portrait' ? 'phone' : 'landscape'} /> : null}
    </View>
  )
}

function LibraryRow({
  item,
  recent = false,
  device = false,
}: {
  item: LibraryItem
  recent?: boolean
  device?: boolean
}) {
  const content = (
    <>
      <ItemArt item={item} recent={recent} />
      <ItemCopy item={item} />
    </>
  )
  return (
    <View style={[styles.row, recent ? styles.recent : styles.rowBorder]}>
      {item.detail ? (
        <Pressable accessibilityRole="link" accessibilityLabel={item.name} onPress={item.detail} style={styles.rowBody}>
          {content}
        </Pressable>
      ) : (
        <View style={styles.rowBody}>{content}</View>
      )}
      {item.action && (
        <Action label={item.action.label} action={item.action.run} quiet={device || item.action.label === 'Update'} />
      )}
    </View>
  )
}

function TileContent({ item }: { item: LibraryItem }) {
  const art = item.cover ?? item.image
  return (
    <>
      {art && <Image source={art} contentFit="cover" style={styles.cover} />}
      <ItemCopy item={item} />
    </>
  )
}

function MoreGames({ rows }: { rows: LibraryItem[] }) {
  return (
    <View style={styles.stack}>
      {rows.map((row, index) =>
        index % 2 === 0 ? (
          <View key={row.id} style={styles.gridRow}>
            {rows.slice(index, index + 2).map((item) => (
              <View key={item.id} style={styles.tile}>
                {item.detail ? (
                  <Pressable
                    accessibilityRole="link"
                    accessibilityLabel={item.name}
                    onPress={item.detail}
                    style={styles.stack}
                  >
                    <TileContent item={item} />
                  </Pressable>
                ) : (
                  <TileContent item={item} />
                )}
                {item.action && (
                  <View style={styles.alignStart}>
                    <Action label={item.action.label} action={item.action.run} />
                  </View>
                )}
              </View>
            ))}
            {index + 1 === rows.length && <View style={styles.tile} />}
          </View>
        ) : null,
      )}
    </View>
  )
}

const LOADING_MESSAGE = 'Loading games…'

// Announces each message once when it appears. The matching visible text is not a live region.
function useAnnouncement(message?: string) {
  useEffect(() => {
    if (message) AccessibilityInfo.announceForAccessibility(message)
  }, [message])
}

export function LibraryScreen({
  tab,
  deviceAvailable = true,
  layout,
  rows,
  recent = [],
  updates = [],
  pending,
  error,
  launchError,
  refresh,
  refreshing = false,
  profileInitial,
  manage,
  selectTab,
  selectLayout,
  goTo,
  goToProfile,
}: LibraryProps) {
  useAnnouncement(pending ? LOADING_MESSAGE : error)

  const isDevice = tab === 'device'
  const showingUpdates = !isDevice && layout === 'updates' && updates.length > 0
  const more = rows.filter((item) => recent.every((entry) => entry.id !== item.id))
  const updated = updates[0]
  const hasUpdates = !isDevice && updates.length > 0
  const list = layout === 'list'
  const onlyRecent = !list && recent.length > 0 && !more.length
  const showsRecent = !list && !onlyRecent && recent.length > 0
  return (
    <SafeAreaView edges={['top', 'left', 'right']} style={styles.page}>
      <ScrollView
        keyboardShouldPersistTaps="handled"
        contentContainerStyle={styles.content}
        refreshControl={
          refresh ? (
            <RefreshControl
              colors={[tone.accent]}
              progressBackgroundColor={tone.background}
              tintColor={tone.text}
              refreshing={refreshing}
              onRefresh={refresh}
            />
          ) : undefined
        }
      >
        <View style={styles.header}>
          <Text variant="mobileLobby.libraryTitle" color={tone.text} accessibilityRole="header">
            Library
          </Text>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Profile"
            style={styles.profile}
            onPress={goToProfile}
          >
            {profileInitial ? (
              <Text variant="ui.eyebrow" color={tone.text}>
                {profileInitial}
              </Text>
            ) : (
              <Icon name="me" color={tone.text} size={metrics.icon.lg} />
            )}
          </Pressable>
        </View>
        {deviceAvailable ? (
          <View accessibilityRole="tablist" style={styles.source}>
            {(['azcade', 'device'] as const).map((key) => (
              <Pressable
                key={key}
                accessibilityRole="tab"
                accessibilityState={{ selected: tab === key }}
                style={[styles.sourceTab, tab === key && styles.selectedSource]}
                onPress={() => selectTab(key)}
              >
                <Text variant="ui.caption" color={tone.text}>
                  {key === 'azcade' ? 'From AZCADE' : 'On This Device'}
                </Text>
              </Pressable>
            ))}
          </View>
        ) : manage ? (
          <Pressable accessibilityRole="link" onPress={manage}>
            <Text variant="ui.body" color={tone.primary}>
              Manage
            </Text>
          </Pressable>
        ) : null}
        {!showingUpdates && hasUpdates && (
          <Pressable accessibilityRole="button" onPress={() => selectLayout('updates')} style={styles.notice}>
            <Glyph name="notice" />
            <Text variant="ui.bodyStrong" color={tone.text} style={styles.copy}>
              Updates · {updates.length}
            </Text>
            <Glyph name="next" />
          </Pressable>
        )}
        {pending || error ? (
          <Text variant="ui.body" color={pending ? tone.muted : tone.text}>
            {pending ? LOADING_MESSAGE : error}
          </Text>
        ) : showingUpdates ? (
          <View style={styles.stack}>
            <Text variant="mobileLobby.heading" accessibilityRole="header" color={tone.text}>
              Updates
            </Text>
            {updated.cover && <Image source={updated.cover} contentFit="cover" style={styles.updateCover} />}
            {updates.map((item) => (
              <View key={item.id} style={styles.stack}>
                <LibraryRow item={item} />
                <Text variant="ui.caption" color={tone.muted}>
                  You can keep playing until you update.
                </Text>
              </View>
            ))}
          </View>
        ) : isDevice ? (
          <View style={styles.stack}>
            <View style={styles.header}>
              <View style={styles.copy}>
                <Text variant="mobileLobby.heading" accessibilityRole="header" color={tone.text}>
                  Not from AZCADE
                </Text>
                <Text variant="ui.body" color={tone.muted}>
                  Other games on this Seeker
                </Text>
              </View>
              {manage && (
                <Pressable accessibilityRole="link" onPress={manage}>
                  <Text variant="ui.body" color={tone.primary}>
                    Manage
                  </Text>
                </Pressable>
              )}
            </View>
            {rows.map((item) => (
              <LibraryRow key={item.id} item={item} device />
            ))}
          </View>
        ) : !rows.length ? (
          <View style={styles.stack}>
            <Text variant="ui.body" color={tone.muted}>
              No games installed yet.
            </Text>
            <Pressable accessibilityRole="link" onPress={() => goTo('/categories')}>
              <Text variant="ui.body" color={tone.primary}>
                Discover games
              </Text>
            </Pressable>
          </View>
        ) : (
          <>
            {showsRecent && (
              <View style={styles.stack}>
                <Text variant="mobileLobby.heading" accessibilityRole="header" color={tone.text}>
                  Recently played
                </Text>
                {recent.map((item) => (
                  <LibraryRow key={item.id} item={item} recent />
                ))}
              </View>
            )}
            <View style={[styles.stack, showsRecent && styles.sectionSplit]}>
              <View style={styles.header}>
                <Text variant="mobileLobby.heading" accessibilityRole="header" color={tone.text}>
                  {list ? 'All games' : onlyRecent ? 'Recently played' : 'More games'}
                </Text>
                <Pressable
                  accessibilityRole="button"
                  style={styles.layoutHit}
                  onPress={() => selectLayout(list ? 'grid' : 'list')}
                >
                  <Text variant="ui.body" color={tone.primary}>
                    {list ? 'Grid' : 'List'}
                  </Text>
                </Pressable>
              </View>
              {list || onlyRecent ? (
                (onlyRecent ? recent : rows).map((item) => <LibraryRow key={item.id} item={item} recent={onlyRecent} />)
              ) : (
                <MoreGames rows={more} />
              )}
            </View>
          </>
        )}
      </ScrollView>
      {/* Outside the scroll area, so a failed Open is visible from any row. */}
      {launchError && (
        <Text variant="ui.body" color={tone.text} style={styles.launchError}>
          {LAUNCH_ERROR_MESSAGE}
        </Text>
      )}
      <SafeAreaView edges={['bottom']} style={styles.navSurface}>
        <View accessibilityRole="tablist" style={styles.tabs}>
          {tabs.map((entry) => {
            const active = entry.href === '/library'
            return (
              <Pressable
                key={entry.href}
                accessibilityRole="tab"
                accessibilityState={{ selected: active }}
                style={styles.tab}
                onPress={() => (active ? selectLayout('grid') : goTo(entry.href))}
              >
                {active && <View style={styles.indicator} />}
                <View style={styles.tabGlyph}>
                  <Glyph name={entry.icon} />
                </View>
                {active && updates.length > 0 && (
                  <View style={styles.badge}>
                    <Text variant="mobileLobby.libraryBadge" color={tone.text}>
                      {updates.length}
                    </Text>
                  </View>
                )}
                <Text variant="mobileLobby.tab" color={active ? tone.text : tone.muted}>
                  {entry.title}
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
  content: { paddingHorizontal: spacing[6], paddingTop: size.headerOffset, paddingBottom: spacing[7], gap: spacing[5] },
  launchError: { paddingHorizontal: spacing[6], paddingVertical: spacing[3] },
  header: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: spacing[4] },
  stack: { gap: spacing[3] },
  // With the content gap, this leaves spacing[7] above the line (Figma 3305:3130).
  sectionSplit: {
    marginTop: spacing[3],
    paddingTop: spacing[6],
    borderTopWidth: metrics.borderWidth,
    borderTopColor: lobby.line,
  },
  copy: { flex: 1, minWidth: spacing[0], gap: spacing[1], alignItems: 'flex-start' },
  profile: {
    width: size.profile,
    height: size.profile,
    borderRadius: radius.full,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundImage: [
      {
        type: 'linear-gradient',
        direction: 'to bottom right',
        colorStops: [{ color: tone.accent }, { color: lobby.profileEnd }],
      },
    ],
  },
  source: {
    flexDirection: 'row',
    backgroundColor: lobby.formatSurface,
    padding: spacing[1],
    borderRadius: radius.mobileLobby.format,
  },
  sourceTab: {
    flex: 1,
    minHeight: size.formatHeight,
    justifyContent: 'center',
    alignItems: 'center',
    borderRadius: radius.mobileLobby.formatActive,
  },
  selectedSource: { backgroundColor: tone.raised },
  notice: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing[3],
    minHeight: spacing.touchTargetMin,
    paddingHorizontal: spacing[5],
    backgroundColor: tone.selection,
    borderRadius: radius.card,
  },
  inline: { flexDirection: 'row', alignItems: 'center', gap: spacing[1] },
  updateTag: { backgroundColor: tone.selection, borderRadius: radius.full, paddingHorizontal: spacing[3] },
  updateCover: { width: '100%', height: size.libraryUpdateCoverHeight, borderRadius: radius.mobileLobby.categoryTile },
  row: { flexDirection: 'row', alignItems: 'center', gap: spacing[4] },
  recent: {
    borderRadius: radius.button,
    overflow: 'hidden',
    backgroundColor: lobby.libraryRecent,
    paddingEnd: spacing[4],
  },
  icon: { width: size.resultIcon, height: size.resultIcon, borderRadius: radius.mobileLobby.resultIcon },
  recentIcon: { width: size.libraryRecentWidth, height: size.libraryRecentHeight, borderRadius: radius.none },
  iconPlaceholder: {
    width: size.resultIcon,
    height: size.resultIcon,
    borderRadius: radius.mobileLobby.resultIcon,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: tone.raised,
    borderWidth: metrics.borderWidth,
    borderColor: lobby.line,
  },
  rowBody: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    minHeight: spacing[11] + spacing[5],
    gap: spacing[4],
  },
  rowBorder: { borderBottomColor: lobby.line, borderBottomWidth: metrics.borderWidth },
  alignStart: { alignSelf: 'flex-start' },
  actionHit: { minHeight: size.actionHitArea, justifyContent: 'center', minWidth: size.featureActionWidth },
  action: {
    backgroundColor: tone.accent,
    minHeight: size.searchActionHeight,
    paddingHorizontal: spacing[4],
    borderRadius: radius.full,
    alignItems: 'center',
    justifyContent: 'center',
  },
  quiet: { backgroundColor: tone.selection },
  layoutHit: { minHeight: spacing.touchTargetMin, justifyContent: 'center' },
  gridRow: { flexDirection: 'row', gap: spacing[4] },
  tile: { flex: 1, gap: spacing[3] },
  cover: { width: '100%', aspectRatio: 4 / 3, borderRadius: radius.card },
  tabs: { flexDirection: 'row' },
  navSurface: {
    backgroundColor: tone.panel,
    borderTopWidth: metrics.borderWidth,
    borderTopColor: lobby.line,
  },
  tab: { flex: 1, minHeight: size.navHeight, alignItems: 'center', justifyContent: 'center', gap: spacing[1] },
  tabGlyph: { height: metrics.icon.xl, justifyContent: 'center' },
  indicator: {
    position: 'absolute',
    top: spacing[0],
    width: size.navIndicator,
    height: size.navBar,
    borderBottomLeftRadius: size.navBar,
    borderBottomRightRadius: size.navBar,
    backgroundColor: tone.accent,
  },
  badge: {
    position: 'absolute',
    top: size.libraryBadgeTop,
    left: '50%',
    transform: [{ translateX: size.libraryBadgeOffset }],
    borderRadius: radius.full,
    minWidth: size.libraryBadgeSize,
    height: size.libraryBadgeSize,
    backgroundColor: tone.accent,
    paddingHorizontal: spacing[2],
    alignItems: 'center',
    justifyContent: 'center',
  },
})
