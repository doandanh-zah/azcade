import { useQuery, useQueryClient } from '@tanstack/react-query'
import { router, useFocusEffect } from 'expo-router'
import { useCallback, useState } from 'react'
import { View } from 'react-native'
import { RowCard } from '@/components/ui/cards'
import { ChipRow } from '@/components/ui/chip'
import { PillButton } from '@/components/ui/pill-button'
import { SectionHeader } from '@/components/ui/section-header'
import { Text } from '@/components/ui/text'
import { setDeviceGamesEnabled } from '@/features/auth/device-games'
import { DeviceGamesSheet } from '@/features/auth/device-games-sheet'
import { getClient } from '@/features/data/client'
import { visibleGames } from '@/features/library/catalog'
import { deviceIcon, GameRow, Page, Status, useDeviceGames } from '@/features/library/shared'
import { colors, spacing } from '@/theme'

const filters = [
  { key: 'all', label: 'All' },
  { key: 'azcade', label: 'AZCADE' },
  { key: 'device', label: 'On device' },
]

export default function Library() {
  const [filter, setFilter] = useState('all')
  const [ask, setAsk] = useState(false)
  const [menu, setMenu] = useState(false)
  const [alphabetical, setAlphabetical] = useState(false)
  const cache = useQueryClient()
  const library = useQuery({ queryKey: ['library'], queryFn: getClient().getLibrary, retry: false })
  const { refetch: refetchLibrary } = library
  useFocusEffect(
    useCallback(() => {
      void refetchLibrary()
    }, [refetchLibrary]),
  )
  const device = useDeviceGames()
  function sorted<T extends { name: string }>(games: T[]) {
    return alphabetical ? [...games].sort((a, b) => a.name.localeCompare(b.name)) : games
  }
  const local = visibleGames(device.isError ? undefined : device.data)
  async function choose(enabled: boolean) {
    await setDeviceGamesEnabled(enabled)
    await cache.invalidateQueries({ queryKey: ['device-games'] })
    setAsk(false)
  }
  return (
    <Page title="Library" action={<PillButton label="Sort" onPress={() => setMenu(!menu)} />}>
      {menu && (
        <View style={{ alignSelf: 'flex-end', gap: spacing[3] }}>
          {['Default', 'Name'].map((label, index) => (
            <PillButton
              key={label}
              label={label}
              onPress={() => {
                setAlphabetical(index === 1)
                setMenu(false)
              }}
            />
          ))}
        </View>
      )}
      <ChipRow chips={filters} selectedKey={filter} onSelect={setFilter} />
      {filter !== 'device' && (
        <>
          <SectionHeader title="AZCADE" />
          {!library.data ? (
            <Status retry={library.isError ? () => void library.refetch() : undefined} />
          ) : library.data.length ? (
            sorted(library.data).map((game) => <GameRow key={game.id} game={game} />)
          ) : (
            <Text variant="ui.body">No games yet</Text>
          )}
        </>
      )}
      {filter !== 'azcade' && (
        <>
          <SectionHeader title="On this device" />
          {device.isError || !device.data ? (
            <Status retry={device.isError ? () => void device.refetch() : undefined} />
          ) : !device.data.enabled ? (
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: spacing[4] }}>
              <Text variant="ui.body" style={{ flex: 1 }}>
                Device games are off
              </Text>
              <PillButton label="Turn on" onPress={() => setAsk(true)} />
            </View>
          ) : local.length ? (
            sorted(local).map((game) => {
              const open = () => router.push({ pathname: '/device-game', params: { slug: game.packageName } })
              return (
                <RowCard
                  key={game.packageName}
                  game={{
                    icon: deviceIcon(game),
                    colors: { ...colors.game.cometCourier, base: colors.surface.raised },
                  }}
                  name={game.name}
                  onDevice
                  subtitle="On device"
                  onPress={open}
                  action={{ label: 'Open', onPress: open }}
                />
              )
            })
          ) : (
            <Text variant="ui.body">No games found on this device</Text>
          )}
        </>
      )}
      {ask && <DeviceGamesSheet onChoice={choose} />}
    </Page>
  )
}
