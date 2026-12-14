import { useQuery } from '@tanstack/react-query'
import { router, useLocalSearchParams } from 'expo-router'
import { useState } from 'react'
import { ScrollView, TextInput, View } from 'react-native'
import { IconButton } from '@/components/ui/button'
import { CategoryTile, MediaCard2Column } from '@/components/ui/cards'
import { ChipRow } from '@/components/ui/chip'
import { Icon } from '@/components/ui/icon'
import { SectionHeader } from '@/components/ui/section-header'
import { Text } from '@/components/ui/text'
import { getClient } from '@/features/data/client'
import { searchFilters } from '@/features/library/catalog'
import { gameArt, imageSource } from '@/features/store/catalog'
import { categoryIcons, GameRow, Page, Status, useCategories, openGame } from '@/features/library/shared'
import { colors, radius, spacing, typography } from '@/theme'

export default function Search() {
  const { slug } = useLocalSearchParams<{ slug?: string }>()
  const [text, setText] = useState('')
  const query = searchFilters(text, slug)
  const browse = !query.text && !query.category
  const categories = useCategories()
  const results = useQuery({ queryKey: ['search', query], queryFn: () => getClient().searchGames(query), retry: false })
  const select = (key: string) => router.setParams({ slug: key })
  const games = results.data ?? []
  const failed = categories.isError || results.isError
  const retry = () => {
    void categories.refetch()
    void results.refetch()
  }
  return (
    <Page title="Search">
      <View
        style={{
          flexDirection: 'row',
          alignItems: 'center',
          gap: spacing[3],
          backgroundColor: colors.surface.default,
          paddingHorizontal: spacing[4],
          borderRadius: radius.card,
        }}
      >
        <Icon name="search" color={colors.text.muted} />
        <TextInput
          accessibilityLabel="Search games"
          value={text}
          onChangeText={setText}
          placeholder="Search games"
          returnKeyType="search"
          placeholderTextColor={colors.text.muted}
          style={[typography['ui.body'], { color: colors.text.primary, minHeight: spacing.touchTargetMin, flex: 1 }]}
        />
        {!!text && <IconButton icon="close" accessibilityLabel="Clear search" onPress={() => setText('')} />}
      </View>
      <ChipRow
        chips={[{ key: 'all', label: 'All' }, ...(categories.data ?? []).map((c) => ({ key: c.id, label: c.name }))]}
        selectedKey={query.category ?? 'all'}
        onSelect={select}
      />
      {failed || categories.isPending || results.isPending ? (
        <Status retry={failed ? retry : undefined} />
      ) : browse ? (
        <>
          <SectionHeader title="Browse categories" onPress={() => router.push('/categories')} />
          <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: spacing[4] }}>
            {categories.data?.map(
              (category, index, items) =>
                index % 2 === 0 && (
                  <View key={category.id} style={{ gap: spacing[4] }}>
                    {items.slice(index, index + 2).map(({ id, name }) => (
                      <CategoryTile
                        key={id}
                        name={name}
                        tile={colors.category[id]}
                        onPress={() => select(id)}
                        icons={categoryIcons(games, id)}
                      />
                    ))}
                  </View>
                ),
            )}
          </ScrollView>
          <SectionHeader title="Games to try" />
          {games.map(
            (game, index) =>
              index % 2 === 0 && (
                <View key={game.id} style={{ flexDirection: 'row', gap: spacing[4] }}>
                  {games.slice(index, index + 2).map((g) => (
                    <MediaCard2Column
                      key={g.id}
                      game={{ ...gameArt(g), screenshot: imageSource(g.screenshots[0]) ?? imageSource(g.keyArt) }}
                      name={g.name}
                      eyebrow={categories.data?.find((c) => c.id === g.category)?.name ?? ''}
                      subtitle={g.description}
                      action={{ label: 'View', onPress: openGame(g) }}
                      onPress={openGame(g)}
                    />
                  ))}
                  {!games[index + 1] && <View style={{ flex: 1 }} />}
                </View>
              ),
          )}
        </>
      ) : games.length ? (
        games.map((g) => <GameRow game={g} key={g.id} />)
      ) : (
        <Text variant="ui.title">No results</Text>
      )}
    </Page>
  )
}
