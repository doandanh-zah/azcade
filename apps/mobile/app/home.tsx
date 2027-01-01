import { useQuery, useQueryClient } from '@tanstack/react-query'
import { router } from 'expo-router'
import { useCallback, useEffect, useRef, useState } from 'react'
import { AppState } from 'react-native'
import { useSignedIn } from '@/features/auth/session'
import { LobbyScreen } from '@/features/store/lobby-screen'
import { useCuratedDiscovery } from '@/features/data/discovery'
import { discoverySections } from '@/features/store/discovery-presentation'
import { getClient } from '@/features/data/client'
import { isClientError } from '@/features/data/client-error'
import { profileInitial } from '@/features/store/catalog'
import { STAGE1_CATEGORY_LABELS } from '@/features/store/stage1-adapter'
import { openGame } from '@/features/library/shared'
import { getApkInstaller } from '@/features/install/apk-installer'
import { useInstalledCards } from '@/features/store/installed-artwork'
import { useInstalledAzcadeGames } from '@/features/install/use-apk-install'

export default function Home() {
  const cache = useQueryClient()
  const signedIn = useSignedIn()
  const catalog = useQuery({ queryKey: ['catalog'], queryFn: getClient().getGames, retry: false })
  const curated = useCuratedDiscovery()
  const sections = discoverySections(curated.isError ? undefined : curated.data, catalog.data ?? [])
  const installed = useInstalledAzcadeGames()
  const [launchError, setLaunchError] = useState(false)
  const games = catalog.data ?? []
  const local = useInstalledCards(installed.data, catalog.data)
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
      curationFailed={curated.isError}
      launchError={launchError}
      refreshing={catalog.isFetching}
      local={local}
      profileInitial={profileInitial(cache)}
      presentation={{
        featured: featured && {
          action:
            featured.price.kind === 'free' || featured.owned
              ? { label: 'Install', run: openGame(featured) }
              : undefined,
          // Wait for device discovery so an installed game never flashes the install caption.
          detail:
            !signedIn && installed.data
              ? [STAGE1_CATEGORY_LABELS[featured.category], 'Wallet required to install'].filter(Boolean).join(' · ')
              : undefined,
        },
        weekendPicks: sections.weekendPicks,
        story:
          sections.story && sections.story.artwork && sections.storyGame
            ? {
                eyebrow: 'Studio story',
                title: sections.story.title,
                description: sections.story.summary ?? '',
                artwork: { uri: sections.story.artwork.url },
                open: openGame(sections.storyGame),
              }
            : undefined,
      }}
      recentlyPlayed={local.slice(1).filter(({ entry }) => entry.recentlyPlayed)}
      browse={browse}
      launch={(packageName) => void launch(packageName)}
      refresh={() => {
        refresh()
        void curated.refetch()
      }}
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
