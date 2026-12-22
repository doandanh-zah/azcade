import { Image } from 'expo-image'
import { Pressable, StyleSheet, View } from 'react-native'
import { Text } from '@/components/ui/text'
import type { Game } from '@/features/data/types'
import { openGame } from '@/features/library/shared'
import { cardMetrics, colors, metrics, radius, spacing } from '@/theme'
import { browseIcons } from './browse-icons'
import { imageSource } from './catalog'

export const browseTone = colors.mobileLean

export function BrowseGlyph({ name }: { name: keyof typeof browseIcons }) {
  const { source, width, height } = browseIcons[name]
  return <Image source={source} contentFit="contain" style={{ width, height }} />
}

export function BrowseGame({
  game,
  feature = false,
  result = false,
}: {
  game: Game
  feature?: boolean
  result?: boolean
}) {
  const open = openGame(game)
  const cover = imageSource(game.keyArt ?? game.screenshots[0])
  if (feature) {
    return (
      <Pressable accessibilityRole="button" accessibilityLabel={game.name} onPress={open} style={styles.card}>
        {cover && <Image source={cover} style={styles.cover} contentFit="cover" />}
        <View style={styles.caption}>
          <Text variant="ui.title" color={browseTone.text}>
            {game.name}
          </Text>
          {!!game.maker && (
            <Text variant="ui.caption" color={browseTone.muted}>
              {game.maker}
            </Text>
          )}
          <Text variant="ui.body" color={browseTone.text} numberOfLines={2}>
            {game.description}
          </Text>
        </View>
      </Pressable>
    )
  }

  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={`${game.name}, ${game.description}`}
      onPress={open}
      style={styles.row}
    >
      <View style={styles.rowContent}>
        <Image source={imageSource(game.icon)} style={styles.gameIcon} contentFit="cover" />
        <View style={styles.copy}>
          <Text variant="ui.title" color={browseTone.text} numberOfLines={1}>
            {game.name}
          </Text>
          <Text variant="ui.caption" color={browseTone.muted} numberOfLines={1}>
            {game.description}
          </Text>
        </View>
        <View style={styles.action}>
          <Text variant="ui.bodyStrong" color={browseTone.accent}>
            View
          </Text>
        </View>
      </View>
      {result && cover && <Image source={cover} style={styles.preview} contentFit="cover" />}
    </Pressable>
  )
}

const styles = StyleSheet.create({
  row: { gap: spacing[4] },
  rowContent: { flexDirection: 'row', alignItems: 'center', gap: spacing[4], paddingVertical: spacing[3] },
  gameIcon: {
    width: cardMetrics.rowIcon,
    height: cardMetrics.rowIcon,
    borderRadius: radius.card,
    backgroundColor: browseTone.panel,
  },
  copy: { flex: 1, gap: spacing[1] },
  action: {
    backgroundColor: browseTone.selection,
    minHeight: spacing.touchTargetMin,
    justifyContent: 'center',
    paddingHorizontal: spacing[5],
  },
  card: { backgroundColor: browseTone.panel, borderRadius: radius.mobileLobby.card, overflow: 'hidden' },
  cover: { width: '100%', aspectRatio: 16 / 9, backgroundColor: browseTone.raised },
  caption: { gap: spacing[1], padding: spacing[4] },
  preview: {
    width: '100%',
    aspectRatio: 16 / 9,
    borderRadius: radius.mobileLobby.card,
    backgroundColor: browseTone.panel,
  },
})

export const browseStyles = StyleSheet.create({
  page: { flex: 1, backgroundColor: browseTone.background },
  content: { paddingHorizontal: spacing[6], paddingBottom: spacing[7], gap: spacing[5] },
  section: { gap: spacing[4] },
  divider: { borderBottomWidth: metrics.borderWidth, borderBottomColor: colors.mobileLobby.line },
  hit: {
    minWidth: spacing.touchTargetMin,
    minHeight: spacing.touchTargetMin,
    justifyContent: 'center',
    alignItems: 'center',
  },
})
