import { router } from 'expo-router'
import { ProfileScreen } from '@/features/profile/profile-screen'
import { ProfileSettings } from '@/features/profile/profile-settings'

export default function Settings() {
  return (
    <ProfileScreen
      done={() => {
        if (router.canGoBack?.()) router.back()
        else router.replace('/library')
      }}
    >
      <ProfileSettings />
    </ProfileScreen>
  )
}
