import { Image } from 'expo-image'
import { Pressable, StyleSheet, View } from 'react-native'
import { Text } from '@/components/ui/text'
import { colors, radius, spacing } from '@/theme'
import type { ImageRef } from '@/features/data/types'
import { imageSource } from './catalog'

/** Callbacks come from the native installer or an explicitly enabled provider. */
export interface DetailAction {
  label: 'Install' | 'Open' | 'Play' | 'Update'
  onPress?: () => void
  busyLabel?: string
  busy?: boolean
}
export function GameActionBar({ caption, action }: { caption: string; action: DetailAction }) {
  return (
    <View style={styles.footer}>
      <Text variant="ui.caption" color={colors.mobileLean.muted}>
        {caption}
      </Text>
      <Pressable
        accessibilityRole="button"
        accessibilityState={{ disabled: action.busy || !action.onPress, busy: action.busy }}
        disabled={action.busy || !action.onPress}
        onPress={action.onPress}
        style={styles.action}
      >
        <Text variant="mobileLobby.gameAction" color={colors.mobileLean.background}>
          {action.busyLabel ?? action.label}
        </Text>
      </Pressable>
    </View>
  )
}
export interface RelatedGamePresentation {
  id: string
  name: string
  description: string
  icon: ImageRef
  onDetail?: () => void
  action: DetailAction
  notice?: 'Update ready'
  inLobby?: boolean
}
export function RelatedGameRow({ game }: { game: RelatedGamePresentation }) {
  return (
    <View style={styles.row}>
      <Pressable
        onPress={game.onDetail}
        disabled={!game.onDetail}
        accessibilityRole="button"
        accessibilityLabel={game.name}
        style={styles.identity}
      >
        <Image source={imageSource(game.icon)} style={styles.icon} />
        <View style={styles.grow}>
          <Text variant="ui.bodyStrong" color={colors.mobileLean.text}>
            {game.name}
          </Text>
          {game.notice ? (
            <Text variant="ui.caption" color={colors.mobileLean.accent}>
              {game.notice}
            </Text>
          ) : (
            <Text variant="ui.caption" numberOfLines={1} color={colors.mobileLean.muted}>
              {game.inLobby ? 'ϟ In Lobby · ' : ''}
              {game.description}
            </Text>
          )}
        </View>
      </Pressable>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={`${game.action.label} ${game.name}`}
        disabled={!game.action.onPress || game.action.busy}
        onPress={game.action.onPress}
        style={[styles.smallAction, game.action.label !== 'Open' && styles.secondary]}
      >
        <Text
          variant="ui.caption"
          color={game.action.label === 'Open' ? colors.mobileLean.background : colors.mobileLean.accent}
        >
          {game.action.label}
        </Text>
      </Pressable>
    </View>
  )
}
const styles = StyleSheet.create({
  footer: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: spacing[6],
    paddingVertical: spacing[4],
    backgroundColor: colors.mobileLean.panel,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: colors.mobileLobby.line,
  },
  action: {
    minHeight: spacing.mobileLobby.gameActionHeight,
    minWidth: spacing.mobileLobby.gameActionWidth,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: spacing.mobileLobby.artInset,
    borderRadius: radius.full,
    backgroundColor: colors.mobileLean.accent,
  },
  row: {
    flexDirection: 'row',
    gap: spacing[4],
    alignItems: 'center',
    paddingVertical: spacing[4],
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: colors.mobileLobby.line,
  },
  identity: { flex: 1, flexDirection: 'row', gap: spacing[4], alignItems: 'center' },
  grow: { flex: 1 },
  icon: { width: spacing.mobileLobby.gameIcon, height: spacing.mobileLobby.gameIcon, borderRadius: radius.button },
  smallAction: {
    minHeight: spacing.touchTargetMin,
    paddingHorizontal: spacing[5],
    justifyContent: 'center',
    borderRadius: radius.full,
    backgroundColor: colors.mobileLean.accent,
  },
  secondary: { backgroundColor: colors.mobileLean.selection },
})
