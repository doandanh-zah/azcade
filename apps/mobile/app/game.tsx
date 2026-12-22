import { useQuery } from '@tanstack/react-query'
import { Image } from 'expo-image'
import { router, useLocalSearchParams } from 'expo-router'
import { useState } from 'react'
import { Pressable, ScrollView, StyleSheet, useWindowDimensions, View } from 'react-native'
import { SafeAreaView } from 'react-native-safe-area-context'
import { IconButton } from '@/components/ui/button'
import { LeanAction, lean } from '@/components/ui/lean'
import { Text } from '@/components/ui/text'
import { getClient } from '@/features/data/client'
import { TBD, type Game } from '@/features/data/types'
import { InstallPermissionSheet } from '@/features/install/install-permission-sheet'
import { useGameInstall } from '@/features/install/use-apk-install'
import { displayAmount } from '@/features/profile/purchase'
import { RelatedGameRow } from '@/features/store/game-detail-actions'
import { DetailSection, GameExtras, type GamePresentation } from '@/features/store/game-detail-presentation'
import { imageSource } from '@/features/store/catalog'
import { STAGE1_CATEGORY_LABELS } from '@/features/store/stage1-adapter'
import { colors, radius, spacing } from '@/theme'

export default function GameScreen() {
  const { slug } = useLocalSearchParams<{ slug?: string }>()
  const game = useQuery({
    queryKey: ['game', slug],
    queryFn: () => getClient().getGame(slug ?? ''),
    enabled: typeof slug === 'string' && !!slug,
    retry: false,
  })
  return (
    <SafeAreaView style={styles.page}>
      {game.data ? (
        <GameDetail key={game.data.id} game={game.data} />
      ) : (
        <View style={styles.content}>
          <BackButton />
          <Text variant="ui.body" accessibilityLiveRegion="polite">
            {game.isError || !slug ? 'Could not load this game.' : 'Loading game…'}
          </Text>
          {game.isError && <LeanAction label="Try again" onPress={() => void game.refetch()} />}
        </View>
      )}
    </SafeAreaView>
  )
}

function BackButton() {
  return (
    <IconButton
      icon="back"
      accessibilityLabel="Back"
      onPress={() => (router.canGoBack() ? router.back() : router.replace('/home'))}
    />
  )
}

export function GameDetail({ game, presentation }: { game: Game; presentation?: GamePresentation }) {
  const portrait = presentation?.layout === 'portrait'
  const installer = useGameInstall(game)
  const { width } = useWindowDimensions()
  const [launchError, setLaunchError] = useState(false)
  const pending =
    installer.stage === 'downloading' || installer.stage === 'verifying' || installer.stage === 'installing'
  const label =
    installer.stage === 'downloading'
      ? 'Downloading…'
      : installer.stage === 'verifying'
        ? 'Verifying APK…'
        : installer.stage === 'installing'
          ? 'Confirm in Android'
          : installer.installed
            ? 'Open'
            : installer.stage === 'error'
              ? 'Try again'
              : 'Install'
  const price = game.price.kind === 'free' ? 'Free' : displayAmount(game.price.amount, game.price.currency)
  const media = portrait && game.screenshots.length ? game.screenshots : [game.keyArt, ...game.screenshots]
  async function launch() {
    setLaunchError(false)
    try {
      setLaunchError(!(await installer.launch()))
    } catch {
      setLaunchError(true)
    }
  }
  return (
    <>
      <ScrollView contentContainerStyle={styles.scroll}>
        <View style={[styles.navigation, !portrait && styles.overlayNavigation]}>
          <BackButton />
        </View>
        <ScrollView
          horizontal
          showsHorizontalScrollIndicator={false}
          contentContainerStyle={[styles.gallery, portrait && styles.portraitGallery]}
          accessibilityLabel="Game images"
        >
          {media.map((image, index) => (
            <Image
              key={index}
              source={imageSource(image)}
              contentFit="cover"
              accessibilityLabel={`${game.name} image ${index + 1}`}
              style={
                portrait
                  ? styles.portrait
                  : [styles.cover, { width, height: width / spacing.mobileLobby.gameLandscapeRatio }]
              }
            />
          ))}
        </ScrollView>
        <View style={styles.content}>
          <View style={styles.identity}>
            <Image source={imageSource(game.icon)} style={styles.icon} contentFit="cover" />
            <View style={styles.grow}>
              <Text variant="mobileLobby.gameTitle" color={lean.text} accessibilityRole="header">
                {game.name}
              </Text>
              {game.maker !== TBD && (
                <Text variant="ui.caption" color={lean.primary}>
                  by {game.maker}
                </Text>
              )}
            </View>
          </View>
          <Text variant="mobileLobby.gameBody" color={lean.muted}>
            {presentation?.tagline ?? game.description}
          </Text>
          {presentation && <GameExtras data={presentation} installed={installer.installed} />}
          <View style={styles.section}>
            <Text variant="mobileLobby.heading" color={lean.text} accessibilityRole="header">
              Information
            </Text>
            {game.maker !== TBD && <Information label="Developer" value={game.maker} />}
            <Information label="Format" value="Android game" />
            <Information label="Category" value={STAGE1_CATEGORY_LABELS[game.category]} />
            {presentation?.information?.map((row) => (
              <Information key={row.label} label={row.label} value={row.value} />
            ))}
            <Information label="Price" value={price} />
          </View>
          {!!presentation?.related?.length && (
            <DetailSection title="You Might Also Like" action={{ label: 'See All', onPress: presentation.onRelated }}>
              {presentation.related.map((item) => (
                <RelatedGameRow key={item.id} game={item} />
              ))}
            </DetailSection>
          )}
          {presentation?.copyright && (
            <Text variant="ui.caption" color={lean.muted}>
              {presentation.copyright}
            </Text>
          )}
          {installer.stage === 'installing' && (
            <Text variant="ui.caption" accessibilityLiveRegion="polite">
              Review the Android prompt to finish installing.
            </Text>
          )}
          {(installer.errorMessage || launchError) && (
            <Text variant="ui.body" accessibilityRole="alert" color={colors.status.error}>
              {launchError ? 'Could not open this game.' : installer.errorMessage}
            </Text>
          )}
        </View>
      </ScrollView>
      <View style={styles.footer}>
        <Text variant="ui.caption" color={lean.muted}>
          {presentation?.progress ? `${presentation.progress.played} played` : price}
        </Text>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={installer.installed ? 'Open game' : label}
          accessibilityState={{ disabled: pending, busy: pending }}
          disabled={pending}
          onPress={() => void (installer.installed ? launch() : installer.install())}
          style={styles.primary}
        >
          <Text variant="mobileLobby.gameAction" color={lean.background}>
            {label}
          </Text>
        </Pressable>
      </View>
      <InstallPermissionSheet
        visible={installer.stage === 'permissionRequired'}
        gameName={game.name}
        onOpenSettings={() => void installer.openInstallPermissionSettings()}
        onContinue={() => void installer.install()}
        onDismiss={installer.dismissPermissionGuide}
      />
    </>
  )
}

function Information({ label, value }: { label: string; value: string }) {
  return (
    <View style={styles.information}>
      <Text variant="mobileLobby.gameInfo" color={lean.muted}>
        {label}
      </Text>
      <Text variant="mobileLobby.gameInfo" color={lean.text}>
        {value}
      </Text>
    </View>
  )
}

const styles = StyleSheet.create({
  page: { flex: 1, backgroundColor: lean.background },
  scroll: { paddingBottom: spacing[6] },
  navigation: { paddingHorizontal: spacing[6], paddingBottom: spacing[3] },
  gallery: { gap: spacing.mobileLobby.categoryGap },
  portraitGallery: { paddingHorizontal: spacing[6] },
  overlayNavigation: { position: 'absolute', top: spacing[2], left: 0, zIndex: 1 },
  cover: { backgroundColor: lean.panel },
  portrait: {
    width: spacing.mobileLobby.gameMediaWidth,
    height: spacing.mobileLobby.gameMediaHeight,
    borderRadius: radius.mobileLobby.card,
    backgroundColor: lean.panel,
  },
  content: { padding: spacing[6], gap: spacing[5] },
  identity: { flexDirection: 'row', alignItems: 'center', gap: spacing[4] },
  icon: {
    width: spacing.mobileLobby.gameIcon,
    height: spacing.mobileLobby.gameIcon,
    borderRadius: radius.mobileLobby.gameIcon,
    backgroundColor: lean.panel,
  },
  grow: { flex: 1 },
  section: {
    gap: spacing[4],
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: colors.mobileLobby.line,
    paddingTop: spacing[6],
  },
  information: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    gap: spacing[4],
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: colors.mobileLobby.line,
    paddingVertical: spacing[3],
  },
  footer: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: spacing[6],
    paddingVertical: spacing[4],
    backgroundColor: lean.panel,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: colors.mobileLobby.line,
  },
  primary: {
    minHeight: spacing.mobileLobby.gameActionHeight,
    minWidth: spacing.mobileLobby.gameActionWidth,
    alignItems: 'center',
    paddingHorizontal: spacing.mobileLobby.artInset,
    justifyContent: 'center',
    borderRadius: radius.full,
    backgroundColor: lean.accent,
  },
})
