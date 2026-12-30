import { useQuery, useQueryClient } from '@tanstack/react-query'
import { router, useFocusEffect } from 'expo-router'
import { useCallback, useState } from 'react'
import { getClient } from '@/features/data/client'
import { getApkInstaller } from '@/features/install/apk-installer'
import { matchesInstalledGame, useInstalledAzcadeGames } from '@/features/install/use-apk-install'
import { visibleGames } from '@/features/library/catalog'
import { LibraryScreen, type LibraryItem, type LibraryLayout } from '@/features/library/library-screen'
import { openGame, useDeviceGames } from '@/features/library/shared'
import { imageSource, profileInitial } from '@/features/store/catalog'

export default function Library() {
  const initial = profileInitial(useQueryClient())
  const library = useInstalledAzcadeGames()
  const catalog = useQuery({ queryKey: ['catalog'], queryFn: getClient().getGames, retry: false })
  const device = useDeviceGames()
  const [tab, setTab] = useState<'azcade' | 'device'>('azcade')
  const [layout, setLayout] = useState<LibraryLayout>('grid')
  const [launchError, setLaunchError] = useState(false)
  const { refetch } = library
  useFocusEffect(
    useCallback(() => {
      void refetch()
    }, [refetch]),
  )

  async function launch(packageName: string) {
    setLaunchError(false)
    try {
      setLaunchError(!(await getApkInstaller().launchGame(packageName)))
    } catch {
      setLaunchError(true)
    }
  }

  const entries = library.data ?? []
  const installed: LibraryItem[] = entries.map((entry) => {
    const game = catalog.data?.find((candidate) => matchesInstalledGame(candidate, entry))
    const packageName = entry.packageName ?? game?.packageName
    return {
      id: entry.packageName ?? entry.gameId ?? '',
      name: game?.name ?? entry.name ?? entry.gameId ?? packageName ?? 'Installed game',
      image: imageSource(game?.icon),
      cover: imageSource(game?.keyArt ?? game?.icon),
      detail: game ? openGame(game) : undefined,
      action: packageName ? { label: 'Open', run: () => void launch(packageName) } : undefined,
    }
  })

  // Device list is opt-in, and the current source does not provide an Open contract.
  const deviceRows: LibraryItem[] = visibleGames(device.isError ? undefined : device.data).map((item) => ({
    id: item.packageName,
    name: item.name,
  }))
  const isDevice = tab === 'device'
  return (
    <LibraryScreen
      tab={tab}
      layout={layout}
      profileInitial={initial || 'G'}
      recent={isDevice ? [] : installed.filter((_, index) => entries[index].recentlyPlayed)}
      rows={isDevice ? deviceRows : installed}
      pending={isDevice ? device.isPending : library.isPending}
      error={
        isDevice
          ? device.isError
            ? 'Could not load device games'
            : undefined
          : library.isError
            ? 'Could not load installed games'
            : undefined
      }
      launchError={!isDevice && launchError}
      refreshing={isDevice ? device.isRefetching : library.isRefetching}
      refresh={isDevice ? () => void device.refetch() : () => void refetch()}
      manage={() => router.push('/settings')}
      selectTab={setTab}
      selectLayout={setLayout}
      goTo={router.replace}
      goToProfile={() => router.push('/profile')}
    />
  )
}
