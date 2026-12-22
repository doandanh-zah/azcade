import { useQuery, useQueryClient } from '@tanstack/react-query'
import { router } from 'expo-router'
import { useState } from 'react'
import { LobbyScreen } from '@/features/store/lobby-screen'
import { getClient } from '@/features/data/client'
import { isClientError } from '@/features/data/client-error'
import { TBD, type Player } from '@/features/data/types'
import { getApkInstaller } from '@/features/install/apk-installer'
import { matchesInstalledGame, useInstalledAzcadeGames } from '@/features/install/use-apk-install'

export default function Home() {
  const cache = useQueryClient()
  const displayName = cache.getQueryData<Player>(['player'])?.displayName
  const profileInitial = displayName && displayName !== TBD ? [...displayName.trim()][0]?.toUpperCase() : undefined
  const played = cache.getQueryData<string[]>(['played-games']) ?? []
  const catalog = useQuery({ queryKey: ['catalog'], queryFn: getClient().getGames, retry: false })
  const installed = useInstalledAzcadeGames()
  const [launchError, setLaunchError] = useState(false)
  const games = catalog.data ?? []
  const local = (installed.data ?? []).map((entry) => {
    const game = games.find((candidate) => matchesInstalledGame(candidate, entry))
    return { entry, game, packageName: entry.packageName ?? game?.packageName }
  })
  const offline = isClientError(catalog.error) && catalog.error.code === 'NETWORK'
  const browse = games.filter((game) => !local.some((row) => row.game?.id === game.id))

  async function launch(packageName: string) {
    setLaunchError(false)
    try {
      setLaunchError(!(await getApkInstaller().launchGame(packageName)))
    } catch {
      setLaunchError(true)
    }
  }

  return (
    <LobbyScreen
      offline={offline}
      loading={catalog.isPending}
      failed={catalog.isError}
      launchError={launchError}
      refreshing={catalog.isFetching}
      local={local}
      profileInitial={profileInitial}
      recentlyPlayed={played
        .flatMap((id) => local.filter((row) => row.game?.id === id || row.entry.gameId === id))
        .slice(0, 2)}
      browse={browse}
      launch={(packageName) => void launch(packageName)}
      refresh={() => void catalog.refetch()}
      navigate={router.push}
      navigateTab={(route) => {
        // Categories is still a drill-down screen and needs a Lobby entry to go back to.
        if (route === '/categories') router.push(route)
        else router.replace(route)
      }}
    />
  )
}
