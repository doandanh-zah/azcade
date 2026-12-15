import { useQuery } from '@tanstack/react-query'
import { router } from 'expo-router'
import { View } from 'react-native'
import { SettingsRow } from '@/components/ui/settings-row'
import { Text } from '@/components/ui/text'
import { getClient } from '@/features/data/client'
import { Page, Wallet, Disconnect, styles } from '@/features/profile/shared'

export default function Profile() {
  const client = getClient()
  const { data } = useQuery({
    queryKey: ['achievement-summary'],
    queryFn: async () => {
      const games = await client.getGames()
      return (await Promise.all(games.map((game) => client.getAchievements(game.id)))).flat()
    },
    retry: false,
  })
  return (
    <Page title="Profile" sheet>
      <Wallet profile />
      <View style={styles.card}>
        <SettingsRow kind="nav" icon="shield" title="Achievements" onPress={() => router.push('/achievements')} />
        {data && (
          <View style={styles.row}>
            <Text variant="mono.numberMd">
              {data.filter((a) => a.state.kind === 'unlocked').length} / {data.length}
            </Text>
            <Text variant="ui.body">unlocked</Text>
          </View>
        )}
      </View>
      <View style={styles.card}>
        <SettingsRow kind="nav" icon="appearance" title="Settings" onPress={() => router.push('/settings')} />
        <Disconnect />
      </View>
    </Page>
  )
}
