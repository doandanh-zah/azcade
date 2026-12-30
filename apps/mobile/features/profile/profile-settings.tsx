import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { router } from 'expo-router'
import { useRef, useState } from 'react'
import { Modal, Pressable, ScrollView, StyleSheet, View } from 'react-native'
import { SafeAreaView } from 'react-native-safe-area-context'
import { Icon, type IconName } from '@/components/ui/icon'
import { Text } from '@/components/ui/text'
import { Toggle } from '@/components/ui/toggle'
import { getClient } from '@/features/data/client'
import { gamePreferences } from '@/features/onboarding/choices'
import { OnboardingScreen } from '@/features/onboarding/screen'
import { readOnboarding, sanitizePreferences, saveOnboarding } from '@/features/onboarding/storage'
import { updateDeviceGames } from '@/features/profile/preferences'
import { colors, metrics, radius, spacing } from '@/theme'

const tone = colors.mobileLean
const panel = colors.mobileLobby

function Row({
  title,
  detail,
  icon,
  trailing,
  onPress,
}: {
  title: string
  detail?: string
  icon: IconName
  trailing?: React.ReactNode
  onPress?: () => void
}) {
  const content = (
    <>
      <View style={styles.icon}>
        <Icon name={icon} size={metrics.icon.sm} color={tone.text} />
      </View>
      <View style={styles.copy}>
        <Text variant="ui.body">{title}</Text>
        {detail && (
          <Text variant="ui.caption" color={panel.profileHint}>
            {detail}
          </Text>
        )}
      </View>
      {trailing ?? (onPress && <Icon name="chevron" color={tone.muted} />)}
    </>
  )
  return onPress ? (
    <Pressable style={styles.row} accessibilityRole="button" onPress={onPress}>
      {content}
    </Pressable>
  ) : (
    <View style={styles.row}>{content}</View>
  )
}

function GamePreferences() {
  const writing = useRef(false)
  const load = useMutation({
    mutationFn: async () => {
      const record = await readOnboarding()
      // A failed storage read falls back to Welcome. Never save that fallback over progress.
      if (record.stage !== 'complete') throw new Error('Preferences unavailable')
      return record
    },
  })
  const save = useMutation({
    mutationFn: async (ids: string[]) => {
      if (!load.data) throw new Error('Preferences unavailable')
      await saveOnboarding({ ...load.data, preferences: sanitizePreferences(ids) })
    },
    onSuccess: () => load.reset(),
    onSettled: () => {
      writing.current = false
    },
  })

  function cancel() {
    if (!writing.current) {
      save.reset()
      load.reset()
    }
  }

  return (
    <>
      <Row title="Game Preferences" icon="layers" onPress={() => !load.isPending && load.mutate()} />
      {load.isError && (
        <Text variant="ui.caption" accessibilityRole="alert">
          Could not load your preferences. Try again.
        </Text>
      )}
      {load.data && (
        <Modal visible animationType="slide" onRequestClose={cancel} testID="game-preferences">
          <OnboardingScreen
            screen={{
              kind: 'taste',
              taste: {
                choices: gamePreferences,
                selected: load.data.preferences,
                editing: true,
                saving: save.isPending,
                saveFailed: save.isError,
                skip: cancel,
                continueWith: (ids) => {
                  if (writing.current) return
                  writing.current = true
                  save.mutate(ids)
                },
              },
            }}
          />
        </Modal>
      )}
    </>
  )
}

export function ProfileSettings({ accountVerified }: { accountVerified?: boolean }) {
  const cache = useQueryClient()
  const [licenses, showLicenses] = useState(false)
  const device = useQuery({ queryKey: ['device-games'], queryFn: getClient().deviceGames.list, retry: false })
  const consent = useMutation({
    scope: { id: 'device-consent' },
    mutationFn: (enabled: boolean) => updateDeviceGames(cache, enabled),
  })
  const close = () => showLicenses(false)

  return (
    <View style={styles.groups}>
      {accountVerified !== undefined && (
        <View style={styles.group}>
          <Text variant="ui.eyebrowCaps" color={panel.profileHint}>
            Account
          </Text>
          <View style={styles.card}>
            <Row
              title="Seeker wallet"
              icon="shield"
              detail="Linked to this profile"
              trailing={
                accountVerified ? (
                  <Text variant="ui.caption" color={colors.status.success}>
                    Verified
                  </Text>
                ) : undefined
              }
            />
          </View>
        </View>
      )}
      <View style={styles.group}>
        <Text variant="ui.eyebrowCaps" color={panel.profileHint}>
          Settings
        </Text>
        <View style={styles.card}>
          {device.data && (
            <Row
              title="Show games on this device"
              icon="library"
              detail="The list stays on this phone."
              trailing={
                <Toggle
                  accessibilityLabel="Show games on this device"
                  value={device.data.enabled}
                  onValueChange={(enabled) => {
                    if (!consent.isPending) consent.mutate(enabled)
                  }}
                />
              }
            />
          )}
          {(device.isError || consent.isError) && (
            <Text variant="ui.caption" accessibilityRole="alert">
              Could not load or save your device preference.
            </Text>
          )}
          <GamePreferences />
          <Row title="Library" icon="library" onPress={() => router.push('/library')} />
          <Row title="Open Source Licenses" icon="doc" onPress={() => showLicenses(true)} />
        </View>
      </View>
      <Modal visible={licenses} onRequestClose={close} animationType="slide">
        <SafeAreaView style={styles.licenses}>
          <ScrollView contentContainerStyle={styles.groups}>
            <Pressable accessibilityRole="button" onPress={close} style={styles.row}>
              <Text variant="ui.body" color={tone.primary}>
                Done
              </Text>
            </Pressable>
            <Text variant="mobileLobby.heading">Open Source Licenses</Text>
            <View style={styles.card}>
              {['React', 'React Native', 'Expo'].map((title) => (
                <Row key={title} title={title} icon="doc" detail="MIT" />
              ))}
              {['Unbounded', 'Be Vietnam Pro', 'JetBrains Mono'].map((title) => (
                <Row key={title} title={title} icon="doc" detail="SIL OFL 1.1" />
              ))}
            </View>
          </ScrollView>
        </SafeAreaView>
      </Modal>
    </View>
  )
}

const styles = StyleSheet.create({
  groups: { gap: spacing[6] },
  group: { gap: spacing[2] },
  card: { backgroundColor: tone.panel, borderRadius: radius.mobileLobby.profilePanel, overflow: 'hidden' },
  row: {
    minHeight: spacing.touchTargetMin,
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: spacing[3],
    paddingVertical: spacing[2],
    gap: spacing[4],
  },
  icon: {
    justifyContent: 'center',
    alignItems: 'center',
    borderRadius: radius.button,
    width: spacing[7],
    height: spacing[7],
    backgroundColor: tone.raised,
  },
  copy: { flex: 1 },
  licenses: { flex: 1, paddingHorizontal: spacing[6], backgroundColor: tone.background },
})
