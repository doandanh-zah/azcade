import { useQuery, useQueryClient } from '@tanstack/react-query'
import { router } from 'expo-router'
import { useCallback, useEffect, useRef, useState } from 'react'
import { AppState } from 'react-native'
import { LobbyScreen } from '@/features/store/lobby-screen'
import { getClient } from '@/features/data/client'
import { isClientError } from '@/features/data/client-error'
import { profileInitial } from '@/features/store/catalog'
import { openGame } from '@/features/library/shared'
import { getApkInstaller } from '@/features/install/apk-installer'
import { matchesInstalledGame, useInstalledAzcadeGames } from '@/features/install/use-apk-install'

export default function Home() {
  const cache = useQueryClient()
  const catalog = useQuery({ queryKey: ['catalog'], queryFn: getClient().getGames, retry: false })
  const installed = useInstalledAzcadeGames()
  const [launchError, setLaunchError] = useState(false)
  const games = catalog.data ?? []
  const local = (installed.data ?? []).map((entry) => {
    const game = games.find((candidate) => matchesInstalledGame(candidate, entry))
    return { entry, game, packageName: entry.packageName ?? game?.packageName }
  })
  const { offline, refresh } = useOfflineRecovery(catalog)
  const browse = games.filter((game) => !local.some((row) => row.game?.id === game.id))

  const featured = browse[0]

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
      profileInitial={profileInitial(cache)}
      presentation={
        featured && (featured.price.kind === 'free' || featured.owned)
          ? { featured: { action: { label: 'Install', run: openGame(featured) } } }
          : undefined
      }
      recentlyPlayed={local.slice(1).filter(({ entry }) => entry.recentlyPlayed)}
      browse={browse}
      launch={(packageName) => void launch(packageName)}
      refresh={refresh}
      navigate={router.push}
      navigateTab={router.replace}
    />
  )
}

const retryDelays = [5000, 15000, 30000]

function useOfflineRecovery({
  error,
  isFetching,
  refetch,
}: {
  error: unknown
  isFetching: boolean
  refetch: (options: { cancelRefetch: boolean }) => Promise<unknown>
}) {
  const offline = isClientError(error) && error.code === 'NETWORK'
  const attempts = useRef(0)
  const [recovering, setRecovering] = useState(false)
  const refresh = useCallback(() => {
    if (offline) setRecovering(true)
    void refetch({ cancelRefetch: false }).finally(() => setRecovering(false))
  }, [offline, refetch])

  useEffect(() => {
    if (!offline) {
      if (!isFetching) {
        attempts.current = 0
      }
      return
    }
    const resume = AppState.addEventListener('change', (state) => {
      if (state === 'active') {
        attempts.current = 0
        refresh()
      }
    })
    const delay = retryDelays[attempts.current]
    const timeout =
      delay !== undefined && !isFetching
        ? setTimeout(() => {
            if (AppState.currentState === 'active') {
              attempts.current++
              refresh()
            }
          }, delay)
        : undefined
    return () => {
      resume.remove()
      clearTimeout(timeout)
    }
  }, [offline, error, isFetching, refresh])
  // A cold query clears its error during a refetch. Keep the offline cards tappable.
  return { offline: offline || (recovering && isFetching), refresh }
}
