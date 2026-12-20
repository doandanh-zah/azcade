import { useQuery } from '@tanstack/react-query'
import { Image } from 'expo-image'
import { router, useLocalSearchParams } from 'expo-router'
import { useState } from 'react'
import { ScrollView, StyleSheet, View } from 'react-native'
import { IconButton } from '@/components/ui/button'
import { LeanAction, LeanPage, lean } from '@/components/ui/lean'
import { Text } from '@/components/ui/text'
import { getClient } from '@/features/data/client'
import type { Game } from '@/features/data/types'
import { InstallPermissionSheet } from '@/features/install/install-permission-sheet'
import { useGameInstall } from '@/features/install/use-apk-install'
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
    <LeanPage
      title="Game details"
      leading={
        <IconButton
          icon="back"
          accessibilityLabel="Back"
          onPress={() => (router.canGoBack() ? router.back() : router.replace('/home'))}
        />
      }
    >
      {game.data ? (
        <GameDetail game={game.data} />
      ) : (
        <>
          <Text variant="ui.body" accessibilityLiveRegion="polite">
            {game.isError || !slug ? 'Could not load this game.' : 'Loading game…'}
          </Text>
          {game.isError && <LeanAction label="Try again" onPress={() => void game.refetch()} />}
        </>
      )}
    </LeanPage>
  )
}

function GameDetail({ game }: { game: Game }) {
  const installer = useGameInstall(game)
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
            ? 'Open game'
            : installer.stage === 'error'
              ? 'Try again'
              : 'Install'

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
      <View style={styles.cover}>
        <Image source={imageSource(game.keyArt)} style={StyleSheet.absoluteFill} contentFit="cover" />
        <View style={styles.identity}>
          <Text variant="ui.sectionTitle" color={lean.text}>
            {game.name}
          </Text>
          <Text variant="ui.caption" color={lean.muted}>
            {STAGE1_CATEGORY_LABELS[game.category]}
          </Text>
        </View>
      </View>
      <LeanAction
        label={label}
        busy={pending}
        primary={!pending}
        onPress={() => void (installer.installed ? launch() : installer.install())}
      />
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
      {game.screenshots.length > 0 && (
        <>
          <Text variant="ui.title">Screenshots</Text>
          <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.gallery}>
            {game.screenshots.map((image, index) => (
              <Image key={index} style={styles.screenshot} source={imageSource(image)} contentFit="cover" />
            ))}
          </ScrollView>
        </>
      )}
      <Text variant="ui.title">About this game</Text>
      <Text variant="ui.body" color={lean.muted}>
        {game.description}
      </Text>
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

const styles = StyleSheet.create({
  cover: {
    height: spacing.leanCover,
    backgroundColor: lean.panel,
    borderRadius: radius.card,
    overflow: 'hidden',
    justifyContent: 'flex-end',
  },
  identity: { backgroundColor: colors.scrim.modal, padding: spacing[4] },
  gallery: { gap: spacing[3] },
  screenshot: {
    width: spacing.leanScreenshot,
    aspectRatio: 1.675,
    borderRadius: radius.button,
    backgroundColor: lean.panel,
  },
})
