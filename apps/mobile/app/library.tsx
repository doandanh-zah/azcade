import { useQuery } from '@tanstack/react-query'
import { router, useFocusEffect } from 'expo-router'
import { useCallback, useState } from 'react'
import { LeanAction, LeanPage, LeanPanel, LeanRow, lean } from '@/components/ui/lean'
import { Text } from '@/components/ui/text'
import { getClient } from '@/features/data/client'
import { getApkInstaller } from '@/features/install/apk-installer'
import { matchesInstalledGame, useInstalledAzcadeGames } from '@/features/install/use-apk-install'
import { openGame } from '@/features/library/shared'
import { imageSource } from '@/features/store/catalog'

export default function Library() {
  const library = useInstalledAzcadeGames()
  const catalog = useQuery({ queryKey: ['catalog'], queryFn: getClient().getGames, retry: false })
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

  return (
    <LeanPage title="Library">
      {launchError && (
        <Text variant="ui.body" accessibilityRole="alert">
          Could not open this game.
        </Text>
      )}
      {library.isError ? (
        <LeanPanel>
          <Text variant="ui.title" accessibilityRole="alert">
            Could not load installed games
          </Text>
          <LeanAction label="Try again" onPress={() => void refetch()} />
        </LeanPanel>
      ) : library.isPending ? (
        <Text variant="ui.body" accessibilityLiveRegion="polite">
          Loading installed games…
        </Text>
      ) : library.data.length ? (
        library.data.map((entry) => {
          const game = catalog.data?.find((candidate) => matchesInstalledGame(candidate, entry))
          const packageName = entry.packageName ?? game?.packageName
          return (
            <LeanRow
              key={entry.packageName ?? entry.gameId}
              title={game?.name ?? entry.name ?? entry.gameId ?? packageName ?? 'Installed game'}
              subtitle="Installed"
              image={imageSource(game?.icon)}
              label={packageName ? 'Open' : 'View'}
              onPress={packageName ? () => void launch(packageName) : game ? openGame(game) : undefined}
            />
          )
        })
      ) : (
        <LeanPanel>
          <Text variant="ui.title">No games installed yet</Text>
          <Text variant="ui.body" color={lean.muted}>
            Install a game from the Store to find it here.
          </Text>
          <LeanAction label="Browse Store" onPress={() => router.replace('/home')} primary />
        </LeanPanel>
      )}
    </LeanPage>
  )
}
