import { useQuery } from '@tanstack/react-query'
import { router, useLocalSearchParams } from 'expo-router'
import { useState } from 'react'
import { Pressable, ScrollView, StyleSheet, TextInput, View } from 'react-native'
import { SafeAreaView } from 'react-native-safe-area-context'
import { Text } from '@/components/ui/text'
import { getClient } from '@/features/data/client'
import { useInstalledAzcadeGames, matchesInstalledGame } from '@/features/install/use-apk-install'
import { searchFilters } from '@/features/library/catalog'
import { Status, useCategories } from '@/features/library/shared'
import {
  BrowseFormats,
  BrowseGame,
  BrowseGlyph,
  CategoryGrid,
  SearchOtherFormat,
  SearchQuickSuggestions,
  instantQuery,
  quickSearches,
  browseStyles,
  browseTone,
} from '@/features/store/browse-ui'
import { type BrowseFormat, gamesForFormat } from '@/features/store/catalog'
import { STAGE1_CATEGORY_LABELS } from '@/features/store/stage1-adapter'
import { colors, radius, spacing, typography } from '@/theme'

export default function Search() {
  const { slug, quick } = useLocalSearchParams<{ slug?: string; quick?: string }>()
  const [text, setText] = useState<string>(() => (!slug && quickSearches.find((label) => label === quick)) || '')
  const [format, setFormat] = useState<BrowseFormat>('all')
  const query = searchFilters(text, text ? undefined : slug)
  function editSearch(value: string) {
    if (slug) router.setParams({ slug: '' })
    if (quick) router.setParams({ quick: '' })
    setText(value)
    if (!value.trim()) setFormat('all')
  }
  const browse = !query.text && !query.category && format === 'all'
  const categories = useCategories()
  const installed = useInstalledAzcadeGames()
  const results = useQuery({ queryKey: ['search', query], queryFn: () => getClient().searchGames(query), retry: false })
  const select = (key: string) => {
    setText('')
    router.setParams({ slug: key })
  }
  const matches = results.data ?? []
  const games = gamesForFormat(matches, format)
  const other =
    query.text &&
    format === 'inApp' &&
    matches.length === 1 &&
    installed.isSuccess &&
    installed.fetchStatus === 'idle' &&
    !installed.data.some((entry) => matchesInstalledGame(matches[0], entry))
      ? matches[0]
      : undefined
  const failed = categories.isError || results.isError
  const retry = () => {
    void categories.refetch()
    void results.refetch()
  }

  return (
    <SafeAreaView style={browseStyles.page}>
      <View style={[styles.header, browseStyles.divider]}>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Back"
          onPress={() => router.back()}
          style={browseStyles.hit}
        >
          <View style={styles.back}>
            <BrowseGlyph name="back" />
          </View>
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
            onChangeText={editSearch}
            placeholder={
              query.category
                ? STAGE1_CATEGORY_LABELS[query.category]
                : format === 'inApp'
                  ? instantQuery
                  : 'Games, Makers, and More'
            }
            returnKeyType="search"
            placeholderTextColor={browseTone.muted}
            selectionColor={browseTone.selection}
            cursorColor={browseTone.accent}
            selectionHandleColor={browseTone.accent}
            style={styles.input}
          />
          {(!!text || !browse) && (
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Clear search"
              onPress={() => editSearch('')}
              style={styles.clear}
              hitSlop={spacing[3]}
            >
              <BrowseGlyph name="clear" />
            </Pressable>
          )}
        </View>
        {!browse && <BrowseFormats selected={format} select={setFormat} />}
        {failed || categories.isPending || results.isPending ? (
          <Status retry={failed ? retry : undefined} />
        ) : browse ? (
          <>
            <SearchQuickSuggestions
              select={(suggestion) => {
                if (suggestion === instantQuery) {
                  editSearch('')
                  setFormat('inApp')
                } else {
                  editSearch(suggestion)
                }
              }}
            />
            {games.length > 0 && (
              <View style={browseStyles.section}>
                <Text variant="mobileLobby.heading" accessibilityRole="header" color={browseTone.text}>
                  Suggested
                </Text>
                <View>
                  {games.slice(0, 4).map((game) => (
                    <View key={game.id} style={browseStyles.divider}>
                      <BrowseGame game={game} />
                    </View>
                  ))}
                </View>
              </View>
            )}
            <View style={browseStyles.section}>
              <Text variant="mobileLobby.heading" accessibilityRole="header" color={browseTone.text}>
                Browse Categories
              </Text>
              <CategoryGrid categories={categories.data ?? []} select={select} />
            </View>
          </>
        ) : other ? (
          <SearchOtherFormat game={other} showAll={() => setFormat('all')} />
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
  clear: {
    width: spacing.mobileLobby.searchHeight,
    height: spacing.mobileLobby.searchHeight,
    alignItems: 'center',
    justifyContent: 'center',
  },
  back: {
    width: spacing.mobileLobby.control,
    height: spacing.mobileLobby.control,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: radius.full,
    backgroundColor: browseTone.raised,
  },
  search: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.mobileLobby.headerGap,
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
})
