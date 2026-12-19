import { router } from 'expo-router'
import { View } from 'react-native'
import { SettingsRow } from '@/components/ui/settings-row'
import { useSession } from '@/features/auth/session'
import { SignIn } from '@/features/auth/sign-in-screen'
import { Disconnect, Page, styles, Wallet } from '@/features/profile/shared'

export default function Profile() {
  const { signedIn, enter } = useSession()
  if (!signedIn) {
    return <SignIn enter={enter} onBrowse={() => router.replace('/home')} />
  }
  return (
    <Page title="Profile" tabRoot>
      <Wallet profile />
      <View style={styles.card}>
        <SettingsRow kind="nav" icon="appearance" title="Settings" onPress={() => router.push('/settings')} />
        <Disconnect />
      </View>
    </Page>
  )
}
