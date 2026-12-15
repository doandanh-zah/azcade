import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import Constants from 'expo-constants'
import { useState } from 'react'
import { Modal, View } from 'react-native'
import { StatusChip } from '@/components/ui/chip'
import { SettingsRow } from '@/components/ui/settings-row'
import { Text } from '@/components/ui/text'
import { getClient } from '@/features/data/client'
import { TBD } from '@/features/data/types'
import {
  notifications,
  type Preference,
  readPreferences,
  savePreference,
  updateDeviceGames,
} from '@/features/profile/preferences'
import { Page, Wallet, Disconnect, Feedback } from '@/features/profile/shared'
import { colors } from '@/theme'

export default function Settings() {
  const [licenses, showLicenses] = useState(false)
  const cache = useQueryClient()
  const prefs = useQuery({ queryKey: ['notifications'], queryFn: readPreferences, retry: false })
  const device = useQuery({ queryKey: ['device-games'], queryFn: getClient().deviceGames.list, retry: false })
  const notification = useMutation({
    scope: { id: 'notification-preferences' },
    mutationFn: async ({ name, enabled }: { name: Preference; enabled: boolean }) => {
      await savePreference(name, enabled)
      await prefs.refetch({ throwOnError: true })
    },
  })
  const consent = useMutation({
    scope: { id: 'device-consent' },
    mutationFn: (enabled: boolean) => updateDeviceGames(cache, enabled),
  })
  const close = () => showLicenses(false)
  return (
    <Page title="Settings">
      <Wallet />
      <Disconnect />
      <Text variant="ui.sectionTitle">Notifications</Text>
      {prefs.data ? (
        notifications.map((name) => (
          <SettingsRow
            key={name}
            title={name}
            icon={name === 'Paint reminders' ? 'paint' : 'bell'}
            kind="toggle"
            value={!!prefs.data?.[name]}
            onValueChange={(enabled) => notification.mutate({ name, enabled })}
          />
        ))
      ) : (
        <Feedback error={prefs.error} retry={prefs.refetch} />
      )}
      {notification.isError && <StatusChip kind="error" label="Could not save notifications. Try again." />}
      <Text variant="ui.sectionTitle">Games on this device</Text>
      {consent.isPending ? (
        <Feedback error={null} retry={device.refetch} />
      ) : device.data ? (
        <SettingsRow
          title="Show games on this device"
          icon="library"
          kind="toggle"
          value={device.data.enabled}
          onValueChange={(enabled) => consent.mutate(enabled)}
        />
      ) : (
        <Feedback error={device.error} retry={device.refetch} />
      )}
      {consent.isError && <StatusChip kind="error" label="Could not save. Try again." />}
      <SettingsRow title="Network" icon="globe" kind="badge" badge={<StatusChip kind="neutral" label="Devnet" />} />
      <Text variant="ui.sectionTitle">About</Text>
      <SettingsRow title="Version" icon="info" kind="info" value={Constants.expoConfig?.version ?? TBD} />
      <SettingsRow title="Open source licenses" icon="doc" kind="nav" onPress={() => showLicenses(true)} />
      <SettingsRow title="Map data" icon="globe" kind="info" value="[TBD provider]" />
      <SettingsRow title="Terms" icon="doc" kind="info" value={TBD} />
      <SettingsRow title="Privacy" icon="shield" kind="info" value={TBD} />
      {licenses && (
        <Modal onRequestClose={close}>
          <View style={{ flex: 1, backgroundColor: colors.base.bg }}>
            <Page title="Open source licenses" back={close}>
              {['React', 'React Native', 'Expo'].map((name) => (
                <SettingsRow key={name} title={name} icon="doc" kind="info" value="MIT" />
              ))}
              {['Unbounded', 'Be Vietnam Pro', 'JetBrains Mono'].map((name) => (
                <SettingsRow key={name} title={name} icon="doc" kind="info" value="SIL OFL 1.1" />
              ))}
            </Page>
          </View>
        </Modal>
      )}
    </Page>
  )
}
