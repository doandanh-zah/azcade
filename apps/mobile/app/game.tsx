import { useQuery, useQueryClient } from '@tanstack/react-query'
import { Image } from '@/components/ui/lobby-image'
import { router, useLocalSearchParams } from 'expo-router'
import { useLayoutEffect, useRef, useState } from 'react'
import { Pressable, ScrollView, Share, StyleSheet, useWindowDimensions, View } from 'react-native'
import { SafeAreaView } from 'react-native-safe-area-context'
import { IconButton } from '@/components/ui/button'
import { LeanAction, lean } from '@/components/ui/lean'
import { useSeekerWallet } from '@/components/seeker-wallet-provider'
import { Text } from '@/components/ui/text'
import { useSessionInvalidation, useSignedIn } from '@/features/auth/session'
import { getClient } from '@/features/data/client'
import { getGameProviders, type DetailMetadata } from '@/features/data/game-providers'
import { observePublication, publicationRemoved } from '@/features/data/publication-state'
import { TBD, type Game } from '@/features/data/types'
import { InstallPermissionSheet } from '@/features/install/install-permission-sheet'
import { InstallSignIn } from '@/features/install/install-sign-in'
import { useGameInstall } from '@/features/install/use-apk-install'
import { LAUNCH_ERROR_MESSAGE, useOpenGame } from '@/features/install/use-open-game'
import { displayAmount } from '@/features/profile/purchase'
import { GameMedia } from '@/features/store/game-detail-media'
import { RelatedGameRow } from '@/features/store/game-detail-actions'
import { DetailSection, GameExtras, GameTags, type GamePresentation } from '@/features/store/game-detail-presentation'
import { imageSource } from '@/features/store/catalog'
import { STAGE1_CATEGORY_LABELS } from '@/features/store/stage1-adapter'
import { AppConfig } from '@/constants/app-config'
import { colors, metrics, radius, spacing } from '@/theme'

/** Figma 3308:764. Only for an installed game with an explicit catalog withdrawal. */
const REMOVED_NOTICE = {
  kind: 'removed',
  title: 'No longer on AZCADE',
  body: 'This game was removed from the catalog. Your installed copy still opens, but it will not get updates.',
} as const

/** Approved copy only. `both` has none yet, so it stays hidden. */
const ORIENTATION_LABELS = { portrait: 'Portrait', landscape: 'Landscape' } as const

/** Figma 3350:2372 order. A tag appears only for a declared value, never for null or false. */
function playTags(metadata: DetailMetadata, orientation?: keyof typeof ORIENTATION_LABELS) {
  const tags: string[] = []
  if (orientation) tags.push(ORIENTATION_LABELS[orientation])
  if (metadata.oneHandedSupported === true) tags.push('One-handed')
  if (metadata.offlineSupported === true) tags.push('Offline play')
  return tags
}

export default function GameScreen() {
  const cache = useQueryClient()
  const { slug } = useLocalSearchParams<{ slug?: string }>()
  const game = useQuery({
    queryKey: ['game', slug],
    queryFn: () => getClient().getGame(slug ?? ''),
    enabled: typeof slug === 'string' && !!slug,
    retry: false,
  })
  const details = useQuery({
    queryKey: ['game-details', slug],
    queryFn: () => getGameProviders().details(slug ?? ''),
    enabled: !!slug,
    retry: false,
  })
  const release = useQuery({
    queryKey: ['game-release', slug],
    queryFn: async () => observePublication(cache, await getGameProviders().release(slug ?? '')),
    enabled: !!slug,
    retry: false,
  })
  const coherent =
    !details.data ||
    !release.data ||
    (details.data.gameId === release.data.gameId &&
      (!details.data.revisionId ||
        (release.data.state === 'live' && details.data.revisionId === release.data.release?.publishedRevisionId)))
  // Play metadata is declared per revision, so it waits until the live release confirms that revision.
  // A failed refetch keeps the last data: only another revision or a removal withdraws the confirmation.
  const revisionConfirmed =
    release.data?.state === 'live' &&
    !!details.data?.revisionId &&
    details.data.revisionId === release.data.release?.publishedRevisionId
  const metadata =
    details.data && !revisionConfirmed
      ? { ...details.data, orientation: null, offlineSupported: null, oneHandedSupported: null }
      : details.data
  return (
    <SafeAreaView style={styles.page}>
      {game.data ? (
        <GameDetail
          key={game.data.id}
          game={game.data}
          metadata={!coherent || (details.isError && !revisionConfirmed) ? undefined : metadata}
          releaseNotes={
            release.isError || release.data?.state !== 'live'
              ? undefined
              : (release.data.release?.releaseNotes ?? undefined)
          }
          removedFromCatalog={publicationRemoved(cache, slug ?? '')}
          metadataFailed={details.isError || release.isError || !coherent}
          retryMetadata={() => {
            void details.refetch()
            void release.refetch()
          }}
        />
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

export function GameDetail({
  game,
  presentation,
  metadata,
  removedFromCatalog,
  releaseNotes,
  metadataFailed,
  retryMetadata,
}: {
  game: Game
  presentation?: GamePresentation
  metadata?: DetailMetadata
  removedFromCatalog?: boolean
  releaseNotes?: string
  metadataFailed?: boolean
  retryMetadata?: () => void
}) {
  const available = metadata?.slug === game.id && metadata.availability === 'available' ? metadata : undefined
  const orientation =
    available?.orientation === 'portrait' || available?.orientation === 'landscape' ? available.orientation : undefined
  const extra =
    presentation ??
    (releaseNotes || available
      ? {
          layout: orientation ?? ('landscape' as const),
          tags: available && playTags(available, orientation),
          about: available?.descriptionLong ?? undefined,
          copyright: available?.copyright ?? undefined,
          release: releaseNotes ? { summary: releaseNotes } : undefined,
        }
      : undefined)
  const portrait = extra?.layout === 'portrait'
  const signedIn = useSignedIn()
  const { account } = useSeekerWallet()
  const invalidateSession = useSessionInvalidation()
  const installer = useGameInstall(game, signedIn, account?.address, invalidateSession)
  const installBlocked = !!removedFromCatalog && !installer.installed
  const extras: GamePresentation | undefined =
    removedFromCatalog && installer.installed ? { layout: 'landscape', ...extra, notice: REMOVED_NOTICE } : extra
  const blocked = useRef(installBlocked)
  const { stage, needsSignIn, dismissPermissionGuide, dismissSignIn } = installer
  useLayoutEffect(() => {
    blocked.current = installBlocked
    if (installBlocked && stage === 'permissionRequired') dismissPermissionGuide()
    if (installBlocked && needsSignIn) dismissSignIn()
  }, [installBlocked, stage, needsSignIn, dismissPermissionGuide, dismissSignIn])
  const { launchError, launch, clearLaunchError } = useOpenGame()
  const install = () => {
    if (blocked.current) return
    clearLaunchError()
    void installer.install()
  }
  const { width } = useWindowDimensions()
  const [shareFailed, setShareFailed] = useState(false)
  // Only live public catalog routes use the built-in APK install flow.
  const catalogApk = !presentation && game.price.kind === 'free'
  async function shareCatalog() {
    setShareFailed(false)
    try {
      await Share.share({ message: `${AppConfig.identity.uri}/catalog?text=${encodeURIComponent(game.name)}` })
    } catch {
      setShareFailed(true)
    }
  }
  const pending =
    installer.checkingSession ||
    installer.stage === 'downloading' ||
    installer.stage === 'verifying' ||
    installer.stage === 'installing'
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
  const suppliedAction = presentation?.action
  const visibleLabel = suppliedAction ? (suppliedAction.busyLabel ?? suppliedAction.label) : label
  const actionPending = suppliedAction ? suppliedAction.busy : pending
  const price = game.price.kind === 'free' ? 'Free' : displayAmount(game.price.amount, game.price.currency)
  const media = portrait && game.screenshots.length ? game.screenshots : [game.keyArt, ...game.screenshots]
  return (
    <>
      <ScrollView contentContainerStyle={styles.scroll}>
        <GameMedia
          items={presentation?.media ?? media.map((image) => ({ image }))}
          onShare={presentation?.onShare ?? (catalogApk ? shareCatalog : undefined)}
          portrait={portrait}
          width={width}
          onBack={() => (router.canGoBack() ? router.back() : router.replace('/home'))}
        />
        <View style={styles.content}>
          {shareFailed && (
            <Text variant="ui.caption" accessibilityRole="alert">
              Could not share this game.
            </Text>
          )}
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
          <Text variant="mobileLobby.gameTagline" color={lean.muted}>
            {presentation?.tagline ?? game.description}
          </Text>
          <GameTags tags={extras?.tags} />
          {catalogApk && !installer.installed && !installBlocked && (
            <View style={styles.inline}>
              <View style={styles.shieldSlot}>
                <Image
                  source={require('../assets/game/check-notice.svg')}
                  tintColor={lean.muted}
                  style={styles.shield}
                />
              </View>
              <Text variant="ui.caption" color={lean.muted} style={styles.flexible}>
                AZCADE checks the game before installation.
              </Text>
            </View>
          )}
          {extras && <GameExtras data={extras} installed={installer.installed} />}
          {installBlocked && (
            <Text variant="ui.caption">No longer on AZCADE. This game is unavailable to install.</Text>
          )}
          {metadataFailed && (
            <View>
              <Text variant="ui.caption">Could not load additional game information.</Text>
              {retryMetadata && <LeanAction label="Try again" onPress={retryMetadata} />}
            </View>
          )}
          <View style={styles.section}>
            <Text variant="mobileLobby.heading" color={lean.text} accessibilityRole="header">
              Information
            </Text>
            {game.maker !== TBD && <Information label="Developer" value={game.maker} />}
            <Information
              label="Format"
              glyph={catalogApk ? 'android' : undefined}
              value={presentation?.format ?? 'Android game'}
            />
            <Information label="Category" value={STAGE1_CATEGORY_LABELS[game.category]} />
            {orientation && (
              <Information label="Plays in" glyph={orientation} value={ORIENTATION_LABELS[orientation]} />
            )}
            {catalogApk && installer.installedByLobby && (
              <Information label="Install source" glyph="shield" value="AZCADE, file checked" />
            )}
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
          {extra?.copyright && (
            <Text variant="ui.caption" color={lean.muted} style={styles.copyright}>
              {extra.copyright}
            </Text>
          )}
        </View>
      </ScrollView>
      <View testID="game-action-region" style={styles.actionRegion}>
        <View style={styles.feedback}>
          {!suppliedAction && installer.stage === 'installing' && (
            <Text variant="ui.caption" accessibilityLiveRegion="polite">
              Review the Android prompt to finish installing.
            </Text>
          )}
          {!suppliedAction && (installer.errorMessage || launchError) && (
            <Text variant="ui.body" color={colors.status.error}>
              {launchError ? LAUNCH_ERROR_MESSAGE : installer.errorMessage}
            </Text>
          )}
        </View>
        <View style={styles.footer}>
          <Text variant="ui.caption" color={lean.muted} style={styles.flexible}>
            {presentation?.footerCaption ?? (presentation?.progress ? `${presentation.progress.played} played` : price)}
          </Text>
          {!installBlocked && (
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={suppliedAction ? visibleLabel : installer.installed ? 'Open game' : label}
              accessibilityState={{
                disabled: actionPending || (!!suppliedAction && !suppliedAction.onPress),
                busy: actionPending,
              }}
              disabled={actionPending || (!!suppliedAction && !suppliedAction.onPress)}
              onPress={() => {
                if (blocked.current) return
                if (suppliedAction) suppliedAction.onPress?.()
                else if (installer.installed) void launch(installer.launch)
                else install()
              }}
              style={styles.primary}
            >
              <Text variant="mobileLobby.gameAction" color={lean.text}>
                {visibleLabel}
              </Text>
            </Pressable>
          )}
        </View>
      </View>
      {!installBlocked && installer.needsSignIn && (
        <InstallSignIn onClose={installer.dismissSignIn} onAuthenticated={installer.dismissSignIn} />
      )}
      <InstallPermissionSheet
        visible={!installBlocked && !suppliedAction && installer.stage === 'permissionRequired'}
        gameName={game.name}
        onOpenSettings={() => {
          if (!blocked.current) void installer.openInstallPermissionSettings()
        }}
        onContinue={install}
        onDismiss={installer.dismissPermissionGuide}
      />
    </>
  )
}

function Information({
  label,
  value,
  glyph,
}: {
  label: string
  value: string
  glyph?: 'android' | 'shield' | 'portrait' | 'landscape'
}) {
  return (
    <View style={styles.information}>
      <Text variant="mobileLobby.gameInfo" color={lean.muted}>
        {label}
      </Text>
      <View style={styles.inline}>
        {glyph === 'android' && (
          <View style={styles.glyphSlot}>
            <Image source={require('../assets/game/android-format.svg')} tintColor={lean.text} style={styles.android} />
          </View>
        )}
        {(glyph === 'portrait' || glyph === 'landscape') && (
          <View style={styles.glyphSlot}>
            <Image
              source={
                glyph === 'portrait'
                  ? require('../assets/library/phone.svg')
                  : require('../assets/library/landscape.svg')
              }
              tintColor={lean.text}
              style={metrics.gameInfo[glyph]}
            />
          </View>
        )}
        {glyph === 'shield' && (
          <View style={styles.shieldSlot}>
            <Image source={require('../assets/game/check-source.svg')} tintColor={lean.text} style={styles.shield} />
          </View>
        )}
        <Text variant="mobileLobby.gameInfo" color={lean.text} style={styles.value}>
          {value}
        </Text>
      </View>
    </View>
  )
}

const styles = StyleSheet.create({
  page: { flex: 1, backgroundColor: lean.background },
  scroll: { paddingBottom: spacing[6] },
  content: { padding: spacing[6], gap: spacing[5] },
  identity: { flexDirection: 'row', alignItems: 'center', gap: spacing[4] },
  icon: {
    width: spacing.mobileLobby.gameIcon,
    height: spacing.mobileLobby.gameIcon,
    borderRadius: radius.mobileLobby.gameIcon,
    backgroundColor: lean.panel,
  },
  grow: { flex: 1 },
  flexible: { flexShrink: 1 },
  value: { flexShrink: 1, textAlign: 'right' },
  inline: { flexShrink: 1, flexDirection: 'row', alignItems: 'center', gap: metrics.iconGapTight },
  copyright: { textAlign: 'center' },
  glyphSlot: { width: metrics.icon.sm, height: metrics.icon.sm, alignItems: 'center', justifyContent: 'center' },
  android: metrics.gameInfo.android,
  shieldSlot: {
    width: metrics.gameInfo.shieldSlot,
    height: metrics.gameInfo.shieldSlot,
    alignItems: 'center',
    justifyContent: 'center',
  },
  shield: metrics.gameInfo.shield,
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
  actionRegion: { backgroundColor: lean.panel },
  feedback: { paddingHorizontal: spacing[6] },
  footer: {
    gap: spacing[3],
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
