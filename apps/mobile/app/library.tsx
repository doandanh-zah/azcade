import { useQuery, useQueryClient } from '@tanstack/react-query'
import { router, useFocusEffect } from 'expo-router'
import { useCallback, useRef, useState } from 'react'
import { useGlobalPublications } from '@/features/data/publication-state'
import { getClient } from '@/features/data/client'
import { getApkInstaller } from '@/features/install/apk-installer'
import { useInstalledCards } from '@/features/store/installed-artwork'
import { useInstalledAzcadeGames } from '@/features/install/use-apk-install'
import { LibraryScreen, type LibraryItem, type LibraryLayout } from '@/features/library/library-screen'
import { openGame } from '@/features/library/shared'
import { imageSource, profileInitial } from '@/features/store/catalog'

export default function Library() {
  const initial = profileInitial(useQueryClient())
  const {
    observations: publications,
    refetch: refetchPublications,
    refreshing: publicationRefreshing,
  } = useGlobalPublications()
  const library = useInstalledAzcadeGames()
  const catalog = useQuery({ queryKey: ['catalog'], queryFn: getClient().getGames, retry: false })
  const [layout, setLayout] = useState<LibraryLayout>('grid')
  // The number of the failed Open, so a repeated failure is a new value and is announced again.
  const [launchError, setLaunchError] = useState<number>()
  const latestOpen = useRef(0)
  const { refetch } = library
  useFocusEffect(
    useCallback(() => {
      void Promise.all([refetch(), refetchPublications()])
    }, [refetch, refetchPublications]),
  )

  // Pushed routes keep the Library mounted, so losing focus is what makes a pending Open stale.
  useFocusEffect(
    useCallback(
      () => () => {
        latestOpen.current += 1
      },
      [],
    ),
  )

  async function launch(packageName: string) {
    const attempt = ++latestOpen.current
    setLaunchError(undefined)
    let opened = false
    try {
      opened = await getApkInstaller().launchGame(packageName)
    } catch {
      // A rejected launch is reported like a refused one.
    }
    if (!opened && attempt === latestOpen.current) setLaunchError(attempt)
  }

  const cards = useInstalledCards(library.data, catalog.data)
  const installed: LibraryItem[] = cards.map(({ entry, game, art, packageName }) => {
    const slug = game?.id ?? entry.gameId ?? ''
    const observed = Object.prototype.hasOwnProperty.call(publications, slug) ? publications[slug] : undefined
    const removed =
      !!observed &&
      observed.publication.state !== 'live' &&
      observed.publication.publicationVersion > observed.liveVersion
    return {
      removed,
      id: entry.packageName ?? entry.gameId ?? '',
      name: art?.name ?? entry.name ?? entry.gameId ?? packageName ?? 'Installed game',
      image: imageSource(art?.icon),
      cover: imageSource(art?.keyArt ?? art?.icon),
      detail: game ? openGame(game) : undefined,
      action: packageName ? { label: 'Open', run: () => void launch(packageName) } : undefined,
    }
  })

  return (
    <LibraryScreen
      tab="azcade"
      deviceAvailable={false}
      layout={layout}
      profileInitial={initial || 'G'}
      recent={installed.filter((_, index) => cards[index].entry.recentlyPlayed)}
      rows={installed}
      pending={library.isPending}
      error={library.isError ? 'Could not load installed games' : undefined}
      launchError={launchError}
      refreshing={library.isRefetching || publicationRefreshing}
      refresh={() => void Promise.all([refetch(), refetchPublications()])}
      manage={() => router.push('/settings')}
      selectTab={() => undefined}
      selectLayout={setLayout}
      goTo={router.replace}
      goToProfile={() => router.push('/profile')}
    />
  )
}
