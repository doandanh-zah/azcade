import { Image } from '@/components/ui/lobby-image'
import { Pressable, ScrollView, StyleSheet, View } from 'react-native'
import { Text } from '@/components/ui/text'
import type { ImageRef } from '@/features/data/types'
import { colors, radius, spacing } from '@/theme'
import { imageSource } from './catalog'
export interface GameMediaItem {
  image: ImageRef
  duration?: string
  onWatch?: () => void
}
export function GameMedia({
  items,
  portrait,
  width,
  onBack,
  onShare,
}: {
  items: GameMediaItem[]
  portrait: boolean
  width: number
  onBack: () => void
  onShare?: () => void
}) {
  const navigation = (
    <View style={styles.navigation}>
      <Pressable accessibilityRole="button" accessibilityLabel="Back" onPress={onBack} style={styles.control}>
        <Image tintColor={colors.mobileLean.text} source={require('../../assets/game/back.svg')} style={styles.back} />
      </Pressable>
      {onShare && (
        <Pressable accessibilityRole="button" accessibilityLabel="Share" onPress={onShare} style={styles.control}>
          <Image
            tintColor={colors.mobileLean.text}
            source={require('../../assets/game/share.svg')}
            style={styles.share}
          />
        </Pressable>
      )}
    </View>
  )
  return (
    <View>
      {portrait && navigation}
      <ScrollView
        horizontal
        showsHorizontalScrollIndicator={false}
        contentContainerStyle={portrait ? styles.rail : undefined}
      >
        {items.map((item, index) => (
          <View
            key={index}
            style={portrait ? styles.portrait : { width, height: width / spacing.mobileLobby.gameLandscapeRatio }}
          >
            <Image
              source={imageSource(item.image)}
              contentFit="cover"
              style={StyleSheet.absoluteFill}
              accessibilityLabel={`Game image ${index + 1}`}
            />
            {item.onWatch && (
              <View pointerEvents="box-none" style={styles.center}>
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel="Watch preview"
                  onPress={item.onWatch}
                  style={styles.play}
                >
                  <Image
                    tintColor={colors.mobileLean.text}
                    source={require('../../assets/game/preview-play.svg')}
                    style={styles.previewGlyph}
                  />
                </Pressable>
              </View>
            )}
            {item.onWatch && item.duration && (
              <View style={styles.duration}>
                <Text variant="ui.caption" color={colors.mobileLean.text}>
                  {item.duration}
                </Text>
              </View>
            )}
          </View>
        ))}
      </ScrollView>
      {!portrait && <View style={styles.overlay}>{navigation}</View>}
    </View>
  )
}
const styles = StyleSheet.create({
  rail: { paddingHorizontal: spacing[6], gap: spacing.mobileLobby.categoryGap },
  portrait: {
    width: spacing.mobileLobby.gameMediaWidth,
    height: spacing.mobileLobby.gameMediaHeight,
    borderRadius: radius.mobileLobby.card,
    overflow: 'hidden',
  },
  navigation: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    paddingHorizontal: spacing[4],
    paddingBottom: spacing[3],
  },
  overlay: { position: 'absolute', top: spacing[2], left: 0, right: 0 },
  control: {
    minWidth: spacing.touchTargetMin,
    minHeight: spacing.touchTargetMin,
    borderRadius: radius.full,
    backgroundColor: colors.material.header,
    alignItems: 'center',
    justifyContent: 'center',
  },
  back: { width: spacing.mobileLobby.gameBackGlyphWidth, height: spacing.mobileLobby.gameBackGlyphHeight },
  share: { width: spacing.mobileLobby.gameShareGlyphWidth, height: spacing.mobileLobby.gameShareGlyphHeight },
  previewGlyph: { width: spacing.mobileLobby.gamePreviewGlyph, height: spacing.mobileLobby.gamePreviewGlyph },
  center: {
    position: 'absolute',
    top: 0,
    right: 0,
    bottom: 0,
    left: 0,
    alignItems: 'center',
    justifyContent: 'center',
  },
  play: {
    width: spacing.mobileLobby.gameIcon,
    height: spacing.mobileLobby.gameIcon,
    backgroundColor: colors.material.header,
    borderRadius: radius.full,
    alignItems: 'center',
    justifyContent: 'center',
  },
  duration: {
    position: 'absolute',
    bottom: spacing[3],
    right: spacing[3],
    paddingHorizontal: spacing[3],
    borderRadius: radius.button,
    backgroundColor: colors.material.header,
  },
})
