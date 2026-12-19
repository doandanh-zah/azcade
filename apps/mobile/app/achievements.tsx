import { useQuery } from '@tanstack/react-query'
import { useLocalSearchParams } from 'expo-router'
import { View } from 'react-native'
import { Icon } from '@/components/ui/icon'
import { Text } from '@/components/ui/text'
import { useSignedIn } from '@/features/auth/session'
import { getClient } from '@/features/data/client'
import { type Achievement, TBD } from '@/features/data/types'
import { Page, Feedback, styles } from '@/features/profile/shared'
import { colors } from '@/theme'

function progress({ state }: Achievement) {
  if (state.kind === 'unlocked') return state.unlockedAt.slice(0, 10)
  if (state.kind === 'secret') return 'Secret'
  return state.progress ? state.progress.current + ' / ' + state.progress.target : 'Locked'
}

export default function Achievements() {
  const { slug } = useLocalSearchParams<{ slug?: string }>()
  const signedIn = useSignedIn()
  const client = getClient()
  const { data, error, refetch } = useQuery({
    queryKey: ['achievement-list', slug],
    enabled: signedIn,
    queryFn: async () => {
      const games = slug ? [await client.getGame(slug)] : await client.getGames()
      return Promise.all(games.map(async (game) => ({ game, items: await client.getAchievements(game.id) })))
    },
  })
  return (
    <Page title="Achievements">
      {!signedIn ? (
        <View style={styles.card}>
          <Text variant="ui.body">Sign in with your Seeker wallet in Profile to view achievements.</Text>
        </View>
      ) : !data ? (
        <Feedback error={error} retry={refetch} />
      ) : (
        data.map(
          ({ game, items }) =>
            items.length > 0 && (
              <View key={game.id} style={styles.card}>
                <Text variant="ui.sectionTitle">{game.name}</Text>
                {items.map((item) => (
                  <View key={item.id} style={styles.row}>
                    <Icon
                      name={item.state.kind === 'unlocked' ? 'check' : 'shield'}
                      color={item.state.kind === 'unlocked' ? colors.achievement.gold : colors.text.muted}
                    />
                    <View style={styles.page}>
                      <Text variant="ui.title">{item.title ?? 'Secret achievement'}</Text>
                      {item.description && <Text variant="ui.body">{item.description}</Text>}
                      <Text variant="mono.value">{progress(item)}</Text>
                      <Text variant="ui.caption">Rarity {item.rarity}</Text>
                    </View>
                    <Text variant="ui.bodyStrong" color={colors.paint.text}>
                      +{TBD} paint
                    </Text>
                  </View>
                ))}
              </View>
            ),
        )
      )}
    </Page>
  )
}
