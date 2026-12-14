import { router } from 'expo-router'
import { View } from 'react-native'
import { SettingsRow } from '@/components/ui/settings-row'
import { Page, Wallet, Disconnect, styles } from '@/features/profile/shared'

export default function Profile() {
  return (
    <Page title="Profile" sheet>
      <Wallet profile />
      <View style={styles.card}>
        <SettingsRow kind="nav" icon="shield" title="Achievements" onPress={() => router.push('/achievements')} />
        <SettingsRow kind="nav" icon="appearance" title="Settings" onPress={() => router.push('/settings')} />
        <Disconnect />
      </View>
    </Page>
  )
}
