import { useQuery } from '@tanstack/react-query'
import { router, useLocalSearchParams } from 'expo-router'
import { useState } from 'react'
import { Pressable, ScrollView, StyleSheet, TextInput, View } from 'react-native'
import { SafeAreaView } from 'react-native-safe-area-context'
import { Text } from '@/components/ui/text'
import { getClient } from '@/features/data/client'
import { searchFilters } from '@/features/library/catalog'
import { Status, useCategories } from '@/features/library/shared'
import {
  BrowseFormats,
  BrowseGame,
  BrowseGlyph,
  CategoryGrid,
  browseStyles,
  browseTone,
} from '@/features/store/browse-ui'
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
  const activeCategories = categories.data?.filter((category) => category.gameCount > 0) ?? []

  return (
    <SafeAreaView style={browseStyles.page}>
      <View style={[styles.header, browseStyles.divider]}>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Back"
          onPress={() => router.back()}
          style={[browseStyles.hit, styles.back]}
        >
          <BrowseGlyph name="back" />
        </Pressable>
        <Text variant="ui.title" accessibilityRole="header" color={browseTone.text} style={styles.headerTitle}>
          Search
        </Text>
        <View style={styles.headerSpacer} />
      </View>
      <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={browseStyles.content}>
        <View style={styles.search}>
          <BrowseGlyph name="search" />
          <TextInput
            accessibilityLabel="Search games"
            value={text}
            onChangeText={setText}
            placeholder="Games, Makers, and More"
            returnKeyType="search"
            placeholderTextColor={browseTone.muted}
            style={styles.input}
          />
          {!!text && (
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Clear search"
              onPress={() => setText('')}
              style={browseStyles.hit}
            >
              <BrowseGlyph name="clear" />
            </Pressable>
          )}
        </View>
        {!browse && <BrowseFormats />}
        {failed || categories.isPending || results.isPending ? (
          <Status retry={failed ? retry : undefined} />
        ) : browse ? (
          <>
            {activeCategories.length > 0 && (
              <View>
                <Text variant="mobileLobby.heading" accessibilityRole="header" color={browseTone.text}>
                  Discover
                </Text>
                {activeCategories.map((category) => (
                  <Pressable
                    accessibilityRole="link"
                    key={category.id}
                    onPress={() => select(category.id)}
                    style={[styles.suggestion, browseStyles.divider]}
                  >
                    <BrowseGlyph name="search" />
                    <Text variant="ui.body" color={browseTone.primary}>
                      {category.name}
                    </Text>
                  </Pressable>
                ))}
              </View>
            )}
            {games.length > 0 && (
              <View style={browseStyles.section}>
                <Text variant="mobileLobby.heading" accessibilityRole="header" color={browseTone.text}>
                  Suggested
                </Text>
                {games.map((game) => (
                  <BrowseGame game={game} key={game.id} />
                ))}
              </View>
            )}
            <View style={browseStyles.section}>
              <Text variant="mobileLobby.heading" accessibilityRole="header" color={browseTone.text}>
                Browse Categories
              </Text>
              <CategoryGrid categories={categories.data ?? []} select={select} />
            </View>
          </>
        ) : games.length ? (
          games.map((game) => <BrowseGame game={game} key={game.id} result />)
        ) : (
          <Text variant="ui.title" color={browseTone.text}>
            No results
          </Text>
        )}
      </ScrollView>
    </SafeAreaView>
  )
}

const styles = StyleSheet.create({
  header: { flexDirection: 'row', alignItems: 'center', paddingHorizontal: spacing[4], paddingBottom: spacing[2] },
  headerTitle: { flex: 1, textAlign: 'center' },
  headerSpacer: { width: spacing.touchTargetMin },
  back: { borderRadius: radius.full, backgroundColor: browseTone.raised },
  search: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing[3],
    backgroundColor: colors.mobileLobby.formatSurface,
    paddingHorizontal: spacing.mobileLobby.searchHitInset,
    borderRadius: radius.button,
  },
  input: {
    ...typography['mobileLobby.search'],
    color: browseTone.text,
    minHeight: spacing.mobileLobby.searchHeight,
    paddingVertical: spacing[1],
    flex: 1,
  },
  suggestion: { flexDirection: 'row', alignItems: 'center', gap: spacing[4], minHeight: spacing.touchTargetMin },
})
