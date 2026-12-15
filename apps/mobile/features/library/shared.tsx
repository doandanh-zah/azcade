import { useQuery } from '@tanstack/react-query'
import { router, useFocusEffect } from 'expo-router'
import { useCallback, type ReactNode, useState } from 'react'
import { ScrollView, View } from 'react-native'
import { SafeAreaView } from 'react-native-safe-area-context'
import { IconButton } from '@/components/ui/button'
import { RowCard, type GameArt } from '@/components/ui/cards'
import { LargeTitleHeader } from '@/components/ui/chrome'
import { Icon } from '@/components/ui/icon'
import { PillButton } from '@/components/ui/pill-button'
import { Text } from '@/components/ui/text'
import { getClient } from '@/features/data/client'
import { gameArt, imageSource } from '@/features/store/catalog'
import type { CategoryId, DeviceGame, Game } from '@/features/data/types'
import { cardMetrics, colors, spacing } from '@/theme'

export function Page({
  title,
  back,
  children,
  action,
}: {
  title: string
  back?: boolean
  children: ReactNode
  action?: ReactNode
}) {
  const [compact, setCompact] = useState(false)
  return (
    <SafeAreaView style={{ flex: 1 }}>
      <View style={{ flexDirection: 'row', alignItems: 'center' }}>
        {back && <IconButton accessibilityLabel="Back" icon="back" onPress={() => router.back()} />}
        <View style={{ flex: 1 }}>
          <LargeTitleHeader title={title} compact={compact} trailing={action} />
        </View>
      </View>
      <ScrollView
        keyboardShouldPersistTaps="handled"
        onScroll={({ nativeEvent }) => setCompact(nativeEvent.contentOffset.y > spacing[7])}
        contentContainerStyle={{
          padding: spacing[5],
          gap: spacing[5],
          paddingBottom: cardMetrics.tabItemHeight + spacing[10],
        }}
      >
        {children}
      </ScrollView>
    </SafeAreaView>
  )
}

export function Status({ retry }: { retry?: () => void }) {
  return retry ? (
    <View style={{ alignItems: 'center', gap: spacing[3] }}>
      <Icon name="alert" color={colors.status.error} />
      <Text variant="ui.body" accessibilityRole="alert">
        Could not load games.
      </Text>
      <PillButton label="Try again" onPress={retry} />
    </View>
  ) : (
    <Icon name="spinner" color={colors.action.text} spin />
  )
}

export function useCategories() {
  return useQuery({ queryKey: ['categories'], queryFn: getClient().getCategories, retry: false })
}

export function useDeviceGames() {
  const query = useQuery({ queryKey: ['device-games'], queryFn: getClient().deviceGames.list, retry: false })
  const { refetch } = query
  useFocusEffect(
    useCallback(() => {
      void refetch()
    }, [refetch]),
  )
  return query
}

// Installed titles must never trigger remote requests for art.
export const deviceIcon = (game: DeviceGame) => (game.icon.kind === 'mock' ? imageSource(game.icon) : undefined)

export function categoryIcons(games: Game[], id: CategoryId): [GameArt, GameArt] {
  const [first, second] = games.filter((game) => game.category === id)
  // Empty categories have no matching app icon. Preserve the tile tints without advertising unrelated games.
  const tile = colors.category[id]
  return [
    second ? gameArt(second) : { colors: { ...colors.game.cometCourier, base: tile.cardTop } },
    first ? gameArt(first) : { colors: { ...colors.game.cometCourier, base: tile.card } },
  ]
}

export const openGame = (game: Game) => () => router.push({ pathname: '/game', params: { slug: game.id } })

export function GameRow({ game }: { game: Game }) {
  const open = openGame(game)
  const playable = game.owned && (game.installed || game.price.kind === 'paid')
  return (
    <RowCard
      game={gameArt(game)}
      name={game.name}
      subtitle={game.description}
      action={{ label: playable ? 'Play' : 'View', onPress: open }}
      onPress={open}
    />
  )
}
