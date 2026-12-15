// Figma v4 store cards (02 Components): Row card 2217:6746, Media card 2217:6743, Media card 2 column 2217:6749,
// Ranked chart card 2217:6542, Category tile 2229:6540, Feature card 2229:6497, Live card 2229:6541,
// Big icon row 2228:6504. Art comes from the data layer; without it a token colored placeholder is drawn.
import { Image, type ImageSource } from 'expo-image'
import type { ReactNode } from 'react'
import { type ImageStyle, Pressable, ScrollView, type StyleProp, StyleSheet, View, type ViewStyle } from 'react-native'
import { OnDeviceBadge, StatusChip } from '@/components/ui/chip'
import { Icon } from '@/components/ui/icon'
import { PillButton } from '@/components/ui/pill-button'
import { Text } from '@/components/ui/text'
import { cardMetrics as m, colors, effects, metrics, radius, spacing } from '@/theme'
import { ambientGlow, type GameColors } from '@/theme/gradients'

export type GameArt = { icon?: ImageSource; screenshot?: ImageSource; colors: GameColors }

function Art({ source, fill, style }: { source?: ImageSource; fill: string; style: StyleProp<ViewStyle> }) {
  return source ? (
    <Image source={source} style={style as StyleProp<ImageStyle>} contentFit="cover" accessibilityIgnoresInvertColors />
  ) : (
    <View style={[style, { backgroundColor: fill }]} />
  )
}

type CardAction = { label: string; onPress?: () => void }

/** Name and subtitle with the pill on the right (Row card). The whole card is the target. */
export function RowCard({
  game,
  name,
  subtitle,
  action,
  onPress,
  onDevice,
}: {
  game: GameArt
  name: string
  subtitle: string
  action: CardAction
  onPress?: () => void
  onDevice?: boolean
}) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={`${name}, ${subtitle}`}
      onPress={onPress}
      style={styles.rowCard}
    >
      <View>
        <Art source={game.icon} fill={game.colors.base} style={styles.rowIcon} />
        {onDevice ? (
          <View style={styles.iconBadge}>
            <OnDeviceBadge style="onIcon" />
          </View>
        ) : null}
      </View>
      <View style={styles.flex}>
        <Text variant="ui.title" numberOfLines={1}>
          {name}
        </Text>
        <Text variant="ui.caption" color={colors.text.muted} numberOfLines={1}>
          {subtitle}
        </Text>
      </View>
      <PillButton tone="onColor" label={action.label} onPress={action.onPress} />
    </Pressable>
  )
}

/** Screenshot over the art tinted bar (Media card). */
export function MediaCard({
  game,
  eyebrow,
  name,
  subtitle,
  action,
  onPress,
}: {
  game: GameArt
  eyebrow: string
  name: string
  subtitle: string
  action: CardAction
  onPress?: () => void
}) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={`${eyebrow}, ${name}, ${subtitle}`}
      onPress={onPress}
      style={[styles.media, { backgroundColor: game.colors.bar }]}
    >
      <Art source={game.screenshot} fill={game.colors.mid} style={styles.mediaShot} />
      <View style={styles.mediaBar}>
        <Art source={game.icon} fill={game.colors.base} style={styles.rowIcon} />
        <View style={styles.flex}>
          <Text variant="ui.caption" color={game.colors.barText} numberOfLines={1}>
            {eyebrow}
          </Text>
          <Text variant="ui.title" numberOfLines={1}>
            {name}
          </Text>
          <Text variant="ui.caption" color={colors.text.muted} numberOfLines={1}>
            {subtitle}
          </Text>
        </View>
        <PillButton tone="onColor" label={action.label} onPress={action.onPress} />
      </View>
    </Pressable>
  )
}

/** Two per row. Bottom row: icon on the left, the pill on the right, bottom aligned. */
export function MediaCard2Column({
  game,
  eyebrow,
  name,
  subtitle,
  action,
  onPress,
}: {
  game: GameArt
  eyebrow: string
  name: string
  subtitle: string
  action: CardAction
  onPress?: () => void
}) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={`${eyebrow}, ${name}, ${subtitle}`}
      onPress={onPress}
      style={[styles.media2, { backgroundColor: game.colors.bar }]}
    >
      <Art source={game.screenshot} fill={game.colors.mid} style={styles.mediaShot2} />
      <View style={styles.media2Body}>
        <Text variant="ui.caption" color={game.colors.barText} numberOfLines={1}>
          {eyebrow}
        </Text>
        <Text variant="ui.title" numberOfLines={1}>
          {name}
        </Text>
        <Text variant="ui.caption" color={colors.text.muted} numberOfLines={1}>
          {subtitle}
        </Text>
        <View style={styles.media2Actions}>
          <Art source={game.icon} fill={game.colors.base} style={styles.smallIcon} />
          <PillButton tone="onColor" label={action.label} onPress={action.onPress} />
        </View>
      </View>
    </Pressable>
  )
}

/** Top charts: the huge rank numeral sits behind a tilted icon. Rank is a real position, never made up. */
export function RankedChartCard({
  game,
  rank,
  name,
  subtitle,
  action,
  onPress,
}: {
  game: GameArt
  rank: number
  name: string
  subtitle: string
  action: CardAction
  onPress?: () => void
}) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={`Rank ${rank}, ${name}, ${subtitle}`}
      onPress={onPress}
      style={[styles.ranked, { backgroundColor: game.colors.card }]}
    >
      <Text variant="display.rank" color={game.colors.cardNumeral} style={styles.rank}>
        {rank}
      </Text>
      <View style={styles.rankedIcon}>
        <Art source={game.icon} fill={game.colors.base} style={styles.bigIcon} />
      </View>
      <View style={styles.rankedText}>
        <Text variant="ui.title" color={colors.text.onArt} numberOfLines={1}>
          {name}
        </Text>
        <Text variant="ui.caption" color={game.colors.cardText} numberOfLines={1}>
          {subtitle}
        </Text>
        <View style={styles.rankedActions}>
          <PillButton tone="onColor" label={action.label} onPress={action.onPress} />
        </View>
      </View>
    </Pressable>
  )
}

/** One of the 12 categories, with two tilted game icons. */
export function CategoryTile({
  name,
  tile,
  icons,
  onPress,
}: {
  name: string
  tile: { card: string; cardTop: string }
  icons: [GameArt, GameArt]
  onPress?: () => void
}) {
  const [back, front] = icons
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={name}
      onPress={onPress}
      style={[styles.tile, { backgroundColor: tile.card }]}
    >
      <View style={[styles.tileIcon, tileIcon(m.tileIconBack)]}>
        <Art source={back.icon} fill={back.colors.base} style={styles.fill} />
      </View>
      <View style={[styles.tileIcon, tileIcon(m.tileIconFront)]}>
        <Art source={front.icon} fill={front.colors.base} style={styles.fill} />
      </View>
      <Text variant="ui.title" color={colors.text.onArt} style={styles.tileName}>
        {name}
      </Text>
    </Pressable>
  )
}

function tileIcon(p: { size: number; left: number; top: number; tilt: string }): ViewStyle {
  return { width: p.size, height: p.size, left: p.left, top: p.top, transform: [{ rotate: p.tilt }] }
}

/** Glowing illustration, centered title and body, one full width capsule. */
export function FeatureCard({
  glow,
  title,
  body,
  action,
}: {
  glow: GameColors
  title: string
  body: string
  action: CardAction
}) {
  return (
    <View style={styles.feature}>
      <View style={styles.featureArt}>
        <View style={[styles.featureGlow, ambientGlow(glow)]} />
        <View style={styles.featureBadge}>
          <Icon name="paint" color={colors.paint.accent} size={m.rowIcon} />
        </View>
      </View>
      <Text variant="ui.sectionTitle" style={styles.center}>
        {title}
      </Text>
      <Text variant="ui.body" color={colors.text.muted} style={styles.center}>
        {body}
      </Text>
      <Pressable accessibilityRole="button" onPress={action.onPress} style={styles.featureButton}>
        <Text variant="ui.pill">{action.label}</Text>
      </Pressable>
    </View>
  )
}

/** Canvas live on Home: a map crop (art slot) with the title and the main pill under it. */
export function LiveCard({
  art,
  chip,
  title,
  subtitle,
  action,
}: {
  art: ReactNode
  chip: string
  title: string
  subtitle: string
  action: CardAction
}) {
  return (
    <View style={styles.live}>
      <View style={styles.liveArt}>
        {art}
        <View style={styles.liveChip}>
          <StatusChip kind="paint" label={chip} />
        </View>
      </View>
      <View style={styles.liveBar}>
        <View style={styles.liveIcon}>
          <Icon name="canvas" color={colors.paint.accent} size={m.tabIcon} />
        </View>
        <View style={styles.flex}>
          <Text variant="ui.title" numberOfLines={1}>
            {title}
          </Text>
          <Text variant="ui.caption" color={colors.text.muted} numberOfLines={1}>
            {subtitle}
          </Text>
        </View>
        <PillButton tone="solid" label={action.label} onPress={action.onPress} />
      </View>
    </View>
  )
}

/** Continue playing: 96 dp icons, no labels, scrolls sideways, the last icon cut at the edge on purpose. */
export function BigIconRow({
  games,
}: {
  games: (GameArt & { key: string; name: string; onDevice?: boolean; onPress?: () => void })[]
}) {
  return (
    <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.bigRow}>
      {games.map((g) => (
        <Pressable key={g.key} accessibilityRole="button" accessibilityLabel={g.name} onPress={g.onPress}>
          <Art source={g.icon} fill={g.colors.base} style={[styles.bigIcon, styles.bigIconEdge]} />
          {g.onDevice ? (
            <View style={styles.iconBadge}>
              <OnDeviceBadge style="onIcon" />
            </View>
          ) : null}
        </Pressable>
      ))}
    </ScrollView>
  )
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  fill: { width: '100%', height: '100%' },
  center: { textAlign: 'center' },
  rowCard: {
    padding: spacing[5],
    gap: spacing[4],
    borderRadius: radius.cardLarge,
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: colors.surface.default,
  },
  rowIcon: { width: m.rowIcon, height: m.rowIcon, borderRadius: radius.button, overflow: 'hidden' },
  iconBadge: { position: 'absolute', right: -spacing[2], bottom: -spacing[2] },
  media: { borderRadius: radius.cardLarge, overflow: 'hidden' },
  mediaShot: { height: m.mediaShot },
  mediaBar: { padding: spacing[5], gap: spacing[4], flexDirection: 'row', alignItems: 'center' },
  media2: { flex: 1, borderRadius: radius.cardLarge, overflow: 'hidden' },
  mediaShot2: { height: m.mediaShot2Col },
  media2Body: { padding: spacing[4], gap: spacing[1] },
  media2Actions: {
    paddingTop: m.actionsPaddingTop,
    flexDirection: 'row',
    alignItems: 'flex-end',
    justifyContent: 'space-between',
  },
  smallIcon: { width: m.smallIcon, height: m.smallIcon, borderRadius: radius.chip, overflow: 'hidden' },
  ranked: {
    width: m.rankedWidth,
    height: m.rankedHeight,
    padding: spacing[5],
    borderRadius: radius.cardLarge,
    overflow: 'hidden',
    justifyContent: 'flex-end',
  },
  rank: { position: 'absolute', left: spacing[4], top: spacing[3] },
  rankedIcon: {
    position: 'absolute',
    right: spacing[5],
    top: spacing[9],
    borderRadius: radius.cardLarge,
    transform: [{ rotate: m.rankedTilt }],
    boxShadow: effects.v3.elevation.card.boxShadow,
  },
  rankedText: { gap: spacing[2] },
  rankedActions: { paddingTop: spacing[3], flexDirection: 'row', justifyContent: 'flex-end' },
  bigIcon: { width: m.bigIcon, height: m.bigIcon, borderRadius: radius.cardLarge, overflow: 'hidden' },
  bigIconEdge: { borderWidth: metrics.borderWidth, borderColor: colors.border.default },
  bigRow: { gap: m.bigIconGap, paddingLeft: spacing[5], paddingBottom: spacing[2] },
  tile: { width: m.tileWidth, height: m.tileHeight, borderRadius: radius.card, overflow: 'hidden' },
  tileIcon: {
    position: 'absolute',
    borderRadius: radius.button,
    overflow: 'hidden',
    boxShadow: effects.v3.elevation.card.boxShadow,
  },
  tileName: { position: 'absolute', left: m.tilePaddingStart, top: m.tileNameTop },
  feature: {
    paddingHorizontal: spacing[7],
    paddingBottom: spacing[7],
    gap: spacing[3],
    borderRadius: radius.cardLarge,
    overflow: 'hidden',
    alignItems: 'center',
    backgroundColor: colors.surface.default,
  },
  featureArt: { height: m.featureArt, alignSelf: 'stretch', alignItems: 'center', justifyContent: 'center' },
  featureGlow: { position: 'absolute', width: m.featureGlow, height: m.featureGlow },
  featureBadge: {
    width: m.featureBadge,
    height: m.featureBadge,
    borderRadius: radius.full,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: metrics.borderWidth,
    borderColor: colors.border.glassEdge,
    backgroundColor: colors.tint.paint,
  },
  featureButton: {
    minHeight: spacing.touchTargetMin,
    paddingHorizontal: spacing[6],
    marginTop: spacing[3],
    borderRadius: radius.full,
    alignSelf: 'stretch',
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: colors.base.bg,
  },
  live: { borderRadius: radius.cardLarge, overflow: 'hidden', backgroundColor: colors.surface.default },
  liveArt: { height: m.liveArt, overflow: 'hidden', backgroundColor: colors.map.land },
  liveChip: { position: 'absolute', left: spacing[5], bottom: spacing[5] },
  liveBar: { padding: spacing[5], gap: spacing[4], flexDirection: 'row', alignItems: 'center' },
  liveIcon: {
    width: spacing[10],
    height: spacing[10],
    borderRadius: radius.button,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: colors.tint.paint,
  },
})
