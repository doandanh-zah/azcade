import { useQuery } from '@tanstack/react-query'
import { Image } from 'expo-image'
import { router } from 'expo-router'
import { StyleSheet, View } from 'react-native'
import { LeanAction, LeanPage, LeanPanel, LeanRow, lean } from '@/components/ui/lean'
import { Text } from '@/components/ui/text'
import { getClient } from '@/features/data/client'
import { openGame } from '@/features/library/shared'
import { imageSource } from '@/features/store/catalog'
import { STAGE1_CATEGORY_LABELS } from '@/features/store/stage1-adapter'
import { radius, spacing } from '@/theme'

export default function Home() {
  const catalog = useQuery({ queryKey: ['catalog'], queryFn: getClient().getGames, retry: false })
  const [featured, ...games] = catalog.data ?? []
  return (
    <LeanPage
      title="Store"
      trailing={<LeanAction label="Search" icon="search" onPress={() => router.push('/search')} />}
    >
      {catalog.isError ? (
        <LeanPanel>
          <Text variant="ui.title" accessibilityRole="alert">
            Could not load the Store
          </Text>
          <Text variant="ui.body" color={lean.muted}>
            Check your connection and try again.
          </Text>
          <LeanAction label="Try again" onPress={() => void catalog.refetch()} />
        </LeanPanel>
      ) : catalog.isPending ? (
        <Text variant="ui.body" accessibilityLiveRegion="polite">
          Loading games…
        </Text>
      ) : featured ? (
        <>
          <View style={styles.feature}>
            <View style={styles.art}>
              {(featured.screenshots.length >= 2
                ? [featured.screenshots[0], featured.keyArt, featured.screenshots[1]]
                : [featured.keyArt]
              ).map((image, index) => (
                <Image key={index} source={imageSource(image)} style={styles.image} contentFit="cover" />
              ))}
            </View>
            <View style={styles.caption}>
              <View style={styles.image}>
                <Text variant="ui.title" numberOfLines={1}>
                  {featured.name}
                </Text>
                <Text variant="ui.caption" color={lean.muted}>
                  {STAGE1_CATEGORY_LABELS[featured.category]}
                </Text>
              </View>
              <LeanAction label="View game" onPress={openGame(featured)} primary />
            </View>
          </View>
          {games.length > 0 && <Text variant="ui.title">Browse games</Text>}
          {games.map((game) => (
            <LeanRow
              key={game.id}
              title={game.name}
              subtitle={STAGE1_CATEGORY_LABELS[game.category]}
              image={imageSource(game.icon)}
              label="View"
              onPress={openGame(game)}
            />
          ))}
        </>
      ) : (
        <LeanPanel>
          <Text variant="ui.title">No games published yet</Text>
          <Text variant="ui.body" color={lean.muted}>
            Published games will appear here.
          </Text>
          <LeanAction label="Refresh" onPress={() => void catalog.refetch()} busy={catalog.isFetching} />
        </LeanPanel>
      )}
    </LeanPage>
  )
}

const styles = StyleSheet.create({
  feature: { height: spacing.leanFeature, backgroundColor: lean.panel, borderRadius: radius.card, overflow: 'hidden' },
  art: { flex: 1, flexDirection: 'row' },
  image: { flex: 1 },
  caption: { padding: spacing[4], gap: spacing[3], flexDirection: 'row', alignItems: 'center' },
})
