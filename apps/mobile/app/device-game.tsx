import { Image } from 'expo-image'
import { imageSource } from '@/features/store/catalog'
import { useLocalSearchParams } from 'expo-router'
import { useState } from 'react'
import { View } from 'react-native'
import { OnDeviceBadge } from '@/components/ui/chip'
import { Icon } from '@/components/ui/icon'
import { PillButton } from '@/components/ui/pill-button'
import { Text } from '@/components/ui/text'
import { visibleGames } from '@/features/library/catalog'
import { Page, Status, useDeviceGames } from '@/features/library/shared'
import { colors, spacing } from '@/theme'

export default function DeviceGame() {
  const { slug } = useLocalSearchParams<{ slug: string }>()
  const device = useDeviceGames()
  const game = visibleGames(device.isError ? undefined : device.data).find((item) => item.packageName === slug)
  const icon = game?.icon.kind === 'mock' ? imageSource(game.icon) : undefined
  const [opened, setOpened] = useState(false)
  return (
    <Page title="On this device" back>
      {device.isError || !device.data ? (
        <Status retry={device.isError ? () => void device.refetch() : undefined} />
      ) : !game ? (
        <Text variant="ui.body">Game unavailable</Text>
      ) : (
        <>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: spacing[4] }}>
            {icon ? (
              <Image source={icon} style={{ width: spacing[10], height: spacing[10] }} />
            ) : (
              <Icon name="seeker" size={spacing[10]} color={colors.text.muted} />
            )}
            <View style={{ flex: 1, gap: spacing[2] }}>
              <Text variant="ui.sectionTitle">{game.name}</Text>
              <OnDeviceBadge />
            </View>
            <PillButton label="Open" onPress={() => setOpened(true)} />
          </View>
          <Text variant="ui.body" color={colors.text.muted}>
            Earns paint: AZCADE games only
          </Text>
          {opened && (
            <Text variant="ui.caption" accessibilityLiveRegion="polite">
              MOCK: Device launch unavailable
            </Text>
          )}
        </>
      )}
    </Page>
  )
}
