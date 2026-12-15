import { useQuery } from '@tanstack/react-query'
import { Image } from 'expo-image'
import { getClient } from '@/features/data/client'
import { router } from 'expo-router'
import { Pressable } from 'react-native'
import { Icon } from '@/components/ui/icon'
import { Text } from '@/components/ui/text'
import { categoryIcons, Page, Status, useCategories } from '@/features/library/shared'
import { colors, radius, spacing } from '@/theme'

export default function Categories() {
  const categories = useCategories()
  const { data: games = [] } = useQuery({ queryKey: ['games'], queryFn: getClient().getGames, retry: false })
  return (
    <Page title="Categories" back>
      {categories.data?.map(({ id, name, gameCount }) => (
        <Pressable
          key={id}
          accessibilityRole="button"
          onPress={() => router.push({ pathname: '/search', params: { slug: id } })}
          style={{ flexDirection: 'row', alignItems: 'center', gap: spacing[4], minHeight: spacing.touchTargetMin }}
        >
          <Image
            source={categoryIcons(games, id)[1].icon}
            style={{
              width: spacing.touchTargetMin,
              height: spacing.touchTargetMin,
              borderRadius: radius.button,
              backgroundColor: colors.category[id].card,
            }}
          />
          <Text variant="ui.title" style={{ flex: 1 }}>
            {name}
          </Text>
          <Text variant="mono.numberMd" color={colors.text.muted}>
            {gameCount}
          </Text>
          <Icon name="chevron" color={colors.text.muted} />
        </Pressable>
      )) ?? <Status retry={categories.isError ? () => void categories.refetch() : undefined} />}
    </Page>
  )
}
