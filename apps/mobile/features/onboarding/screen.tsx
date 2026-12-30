import { Image, type ImageSource } from '@/components/ui/lobby-image'
import { useState } from 'react'
import { Pressable, ScrollView, StyleSheet, View } from 'react-native'
import { SafeAreaView, useSafeAreaInsets } from 'react-native-safe-area-context'
import { Icon } from '@/components/ui/icon'
import { Text } from '@/components/ui/text'
import { colors, metrics, radius, spacing } from '@/theme'

const tone = colors.mobileLean
const palette = colors.mobileLobby
const size = spacing.mobileLobby

const seeker = require('../../assets/brand/onboarding-player-pass.png')
const wordmark = require('../../assets/brand/azcade-wordmark.png')
const verifiedMark = require('../../assets/brand/onboarding-verified.svg')

export interface TasteChoice {
  id: string
  label: string
  art: ImageSource
  wide?: boolean
}

export interface TastePreview {
  choices: TasteChoice[]
  selected?: string[]
  editing?: boolean
  saving?: boolean
  saveFailed?: boolean
  onSelectionChange?: (ids: string[]) => void
  skip: () => void
  continueWith: (ids: string[]) => void
}

type Screen =
  | { kind: 'welcome'; start: () => void; signIn: () => void }
  | { kind: 'taste'; taste: TastePreview }
  | { kind: 'pass'; connect: () => void; guest: () => void }
  | { kind: 'verified' | 'guest'; address?: string; enter: () => void }
  | { kind: 'profileUnavailable'; checking: boolean; enter: () => void }

function Button({
  label,
  onPress,
  secondary,
  disabled,
}: {
  label: string
  onPress: () => void
  secondary?: boolean
  disabled?: boolean
}) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityState={{ disabled }}
      disabled={disabled}
      onPress={onPress}
      style={[styles.button, secondary && styles.secondary, disabled && styles.disabled]}
    >
      <Text variant="ui.title" color={tone.text}>
        {label}
      </Text>
    </Pressable>
  )
}

function Step({ first, right }: { first?: boolean; right?: React.ReactNode }) {
  return (
    <View style={styles.step}>
      <View
        accessibilityRole="progressbar"
        accessibilityValue={{ min: 0, max: 2, now: first ? 1 : 2 }}
        style={styles.progress}
      >
        <View style={[styles.segment, styles.activeSegment]} />
        <View style={[styles.segment, !first && styles.activeSegment]} />
      </View>
      {right}
    </View>
  )
}

function Taste({ taste }: { taste: TastePreview }) {
  const [selected, setSelected] = useState(taste.selected ?? [])
  return (
    <>
      <Step
        first
        right={
          <Pressable accessibilityRole="button" disabled={taste.saving} onPress={taste.skip} style={styles.plainAction}>
            <Text variant="mobileLobby.profileMeta" color={tone.primary}>
              Skip
            </Text>
          </Pressable>
        }
      />
      <View style={styles.headline}>
        <Text variant="mobileLobby.title" accessibilityRole="header">
          What do you like to play?
        </Text>
        <Text variant="mobileLobby.profileMeta" color={palette.profileHint}>
          Pick any. You can change it later.
        </Text>
      </View>
      <View style={styles.tastes}>
        {taste.choices.map(({ id, label, art, wide }) => {
          const active = selected.includes(id)
          return (
            <Pressable
              key={id}
              accessibilityRole="checkbox"
              accessibilityLabel={label}
              disabled={taste.saving}
              accessibilityState={{ checked: active, disabled: taste.saving }}
              onPress={() => {
                const next = active ? selected.filter((item) => item !== id) : [...selected, id]
                setSelected(next)
                taste.onSelectionChange?.(next)
              }}
              style={[styles.choice, wide && styles.wideChoice, active && styles.choiceSelected]}
            >
              <Image source={art} contentFit="cover" style={[styles.tasteArt, wide && styles.wideTasteArt]} />
              <View style={[styles.check, active && styles.checkSelected]}>
                {active && <Icon name="check" color={tone.text} size={metrics.icon.sm} />}
              </View>
              <Text variant="ui.pill" color={active ? palette.ink : tone.text} style={styles.choiceTitle}>
                {label}
              </Text>
            </Pressable>
          )
        })}
      </View>
      <View style={styles.tasteActions}>
        {taste.saveFailed && (
          <Text variant="ui.caption" color={palette.profileHint} accessibilityRole="alert">
            Could not save your preferences. Try again.
          </Text>
        )}
        <Button
          label={`Continue with ${selected.length}`}
          disabled={taste.saving || (!taste.editing && !selected.length)}
          onPress={() => taste.continueWith(selected)}
        />
      </View>
    </>
  )
}

function PlayerPass({
  kind,
  address,
}: {
  kind: 'pass' | 'verified' | 'guest' | 'profileUnavailable'
  address?: string
}) {
  const status = kind === 'verified' ? 'Seeker verified' : kind === 'guest' ? 'Free games' : 'Not verified'
  const title = kind === 'verified' ? 'Seeker player' : kind === 'guest' ? 'Guest on this Seeker' : 'Player profile'
  return (
    <View style={styles.passCard}>
      <Image source={seeker} contentFit="cover" style={styles.passArt} />
      <View style={styles.passCopy}>
        {kind !== 'profileUnavailable' && (
          <View
            style={[
              styles.passBadge,
              kind === 'verified' && styles.verifiedBadge,
              kind === 'guest' && styles.guestBadge,
            ]}
          >
            <Text
              variant="mobileLobby.tab"
              color={
                kind === 'verified'
                  ? colors.status.success
                  : kind === 'guest'
                    ? palette.onboardingGuestText
                    : palette.onboardingBadgeText
              }
            >
              {status}
            </Text>
          </View>
        )}
        <Text variant="ui.pill" color={palette.heroTitle}>
          {title}
        </Text>
        {(address || kind === 'pass') && (
          <Text variant="mobileLobby.heroMeta" color={palette.onboardingPassText}>
            {address ? `${address.slice(0, 4)}…${address.slice(-4)}` : 'Connect to get started'}
          </Text>
        )}
      </View>
    </View>
  )
}

function WalletStage({
  screen,
  completionFailed,
}: {
  completionFailed?: boolean
  screen: Extract<Screen, { kind: 'pass' | 'verified' | 'guest' | 'profileUnavailable' }>
}) {
  const { kind } = screen
  const title =
    kind === 'pass'
      ? 'Connect your wallet'
      : kind === 'verified'
        ? 'You’re all set'
        : kind === 'guest'
          ? 'Play as a guest'
          : 'Player profile'
  const description =
    kind === 'pass'
      ? 'Connecting is free and won’t move any funds.'
      : kind === 'verified'
        ? 'Your profile is linked to this Seeker.'
        : kind === 'guest'
          ? 'You can install and play free games.'
          : undefined
  return (
    <>
      <Step />
      <View style={styles.passContent} accessibilityState={{ busy: kind === 'profileUnavailable' && screen.checking }}>
        <View style={styles.headline}>
          <Text variant="mobileLobby.title" accessibilityRole="header">
            {title}
          </Text>
          {description && (
            <Text variant="mobileLobby.profileMeta" color={palette.profileHint}>
              {description}
            </Text>
          )}
        </View>
        <PlayerPass
          kind={kind}
          address={screen.kind === 'verified' || screen.kind === 'guest' ? screen.address : undefined}
        />
      </View>
      <View style={styles.passActions}>
        {completionFailed && (
          <Text
            variant="mobileLobby.profileMeta"
            color={palette.profileHint}
            accessibilityRole="alert"
            accessibilityLiveRegion="polite"
          >
            Could not save your progress. Try again.
          </Text>
        )}
        {screen.kind === 'pass' ? (
          <>
            <Button label="Connect wallet" onPress={screen.connect} />
            <Button label="Browse as guest" onPress={screen.guest} secondary />
          </>
        ) : (
          <>
            {screen.kind === 'guest' && (
              <View style={styles.notice}>
                <Image source={verifiedMark} tintColor={tone.text} contentFit="contain" style={styles.noticeMark} />
                <View style={styles.noticeCopy}>
                  <Text variant="ui.bodyStrong">Rewards unavailable</Text>
                  <Text variant="ui.caption">This wallet isn’t verified for rewards.</Text>
                </View>
              </View>
            )}
            <Button label="Go to the Lobby" onPress={screen.enter} />
          </>
        )}
      </View>
    </>
  )
}

export function OnboardingScreen({ screen, completionFailed }: { screen: Screen; completionFailed?: boolean }) {
  const { bottom } = useSafeAreaInsets()
  const welcome = screen.kind === 'welcome'
  return (
    <View style={styles.page}>
      {welcome && (
        <View pointerEvents="none" style={styles.welcomeBackdrop}>
          <Image source={seeker} contentFit="cover" style={styles.welcomeArt} />
          <View style={styles.fade} />
        </View>
      )}
      <SafeAreaView style={styles.safe}>
        <ScrollView
          contentContainerStyle={[
            styles.body,
            welcome && styles.welcomeBody,
            screen.kind === 'taste' && { paddingBottom: Math.max(0, size.profileBottom - bottom) },
          ]}
        >
          {screen.kind === 'welcome' ? (
            <>
              <Image
                source={wordmark}
                tintColor={tone.text}
                contentFit="contain"
                accessibilityLabel="AZCADE"
                style={styles.logo}
              />
              <Text variant="mobileLobby.profileWelcome" accessibilityRole="header">
                Indie games for your Seeker.
              </Text>
              <Text variant="mobileLobby.profileMeta" color={palette.profileHint}>
                Find and install games on your Seeker.
              </Text>
              <Button label="Get Started" onPress={screen.start} />
              <Pressable accessibilityRole="button" onPress={screen.signIn} style={[styles.plainAction, styles.signIn]}>
                <Text variant="ui.title" color={tone.primary}>
                  Sign in
                </Text>
              </Pressable>
            </>
          ) : screen.kind === 'taste' ? (
            <Taste taste={screen.taste} />
          ) : (
            <WalletStage screen={screen} completionFailed={completionFailed} />
          )}
        </ScrollView>
      </SafeAreaView>
    </View>
  )
}

const styles = StyleSheet.create({
  page: { flex: 1, backgroundColor: tone.background },
  safe: { flex: 1 },
  body: { flexGrow: 1, paddingHorizontal: spacing[6], paddingBottom: size.profileBottom, gap: spacing[4] },
  welcomeBody: { justifyContent: 'flex-end', gap: spacing[5] },
  welcomeBackdrop: { position: 'absolute', top: 0, left: 0, right: 0, height: size.profileHeroHeight },
  welcomeArt: { width: '100%', height: '100%', opacity: 0.85 },
  fade: {
    ...StyleSheet.absoluteFill,
    backgroundImage: [
      {
        type: 'linear-gradient',
        direction: 'to bottom',
        colorStops: [
          { color: palette.profileBackdropClear, positions: ['35%'] },
          { color: tone.background, positions: ['96%'] },
        ],
      },
    ],
  },
  logo: { width: size.profileWordmarkWidth, height: size.profileWordmarkHeight },
  button: {
    minHeight: size.profileButton,
    paddingHorizontal: spacing[6],
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: radius.full,
    backgroundColor: tone.accent,
  },
  secondary: { backgroundColor: palette.profileGuestButton },
  disabled: { opacity: 0.5 },
  signIn: { alignSelf: 'center' },
  plainAction: { minHeight: spacing.touchTargetMin, justifyContent: 'center' },
  step: {
    minHeight: spacing.touchTargetMin,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  progress: { width: size.onboardingProgressWidth, gap: size.headerGap, flexDirection: 'row' },
  segment: {
    flex: 1,
    height: size.profileProgress,
    backgroundColor: palette.profileGuestButton,
    borderRadius: radius.chip,
  },
  activeSegment: { backgroundColor: tone.primary },
  headline: { gap: spacing[3] },
  passContent: { marginTop: size.onboardingPassTop, gap: size.onboardingResultGap },
  passCard: {
    minHeight: size.onboardingPassHeight,
    justifyContent: 'center',
    paddingHorizontal: size.onboardingPassInset,
    backgroundColor: palette.onboardingPass,
    borderRadius: radius.mobileLobby.profilePanel,
    overflow: 'hidden',
  },
  passArt: {
    position: 'absolute',
    width: size.onboardingPassImageWidth,
    height: size.onboardingPassImageHeight,
    top: size.onboardingPassImageTop,
    right: size.onboardingPassImageRight,
  },
  passCopy: { alignItems: 'flex-start', gap: spacing[2], maxWidth: '52%' },
  passBadge: {
    minHeight: size.onboardingPassBadgeHeight,
    backgroundColor: palette.onboardingBadge,
    paddingHorizontal: spacing[3],
    borderRadius: radius.button,
    justifyContent: 'center',
  },
  verifiedBadge: { backgroundColor: palette.profileVerifiedPanel },
  guestBadge: { backgroundColor: palette.onboardingGuestBadge },
  passActions: { flexGrow: 1, justifyContent: 'center', gap: spacing[4], paddingTop: spacing[7] },
  notice: {
    flexDirection: 'row',
    gap: size.categoryGap,
    backgroundColor: palette.formatSurface,
    borderRadius: radius.mobileLobby.hero,
    paddingHorizontal: size.artInset,
    paddingVertical: spacing[4],
    alignItems: 'flex-start',
  },
  noticeMark: { width: size.onboardingMarkWidth, height: size.onboardingMarkHeight },
  noticeCopy: { flex: 1 },
  tastes: { flexDirection: 'row', flexWrap: 'wrap', gap: size.categoryGap },
  choice: {
    flexGrow: 1,
    flexBasis: '47%',
    backgroundColor: tone.panel,
    borderRadius: radius.mobileLobby.hero,
    overflow: 'hidden',
  },
  wideChoice: { flexBasis: '100%' },
  choiceSelected: { backgroundColor: palette.onboardingTasteSelected },
  tasteArt: { width: '100%', aspectRatio: 8 / 5 },
  wideTasteArt: { aspectRatio: 8 / 3 },
  check: {
    position: 'absolute',
    top: spacing[3],
    right: spacing[3],
    width: size.onboardingTasteCheck,
    height: size.onboardingTasteCheck,
    borderRadius: radius.full,
    borderColor: tone.text,
    borderWidth: metrics.borderWidth,
    backgroundColor: palette.trailerOverlay,
    alignItems: 'center',
    justifyContent: 'center',
  },
  checkSelected: { backgroundColor: tone.accent, borderColor: tone.accent },
  choiceTitle: { paddingHorizontal: spacing[4], paddingVertical: size.searchHitInset },
  tasteActions: { flexGrow: 1, justifyContent: 'flex-end', paddingTop: spacing[4] },
})
