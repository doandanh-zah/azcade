import { useQuery, useQueryClient } from '@tanstack/react-query'
import { useCallback, useState } from 'react'
import { getAuthToken } from '@/features/data/auth-token'
import type { Game } from '@/features/data/types'
import { getApkInstaller, isApkInstallerError, type DiscoveredAzcadeGame, type InstallStage } from './apk-installer'

export const INSTALLED_GAMES_QUERY_KEY = ['installed-azcade-games'] as const

export function matchesInstalledGame(game: Pick<Game, 'id' | 'packageName'>, entry: DiscoveredAzcadeGame): boolean {
  if (entry.gameId && entry.gameId === game.id) return true
  if (game.packageName && entry.packageName && entry.packageName === game.packageName) return true
  return false
}

export function useInstalledAzcadeGames() {
  return useQuery({
    queryKey: INSTALLED_GAMES_QUERY_KEY,
    queryFn: () => getApkInstaller().queryAzcadeGames(),
    retry: false,
  })
}

export function useGameInstall(game: Game, signedIn: boolean) {
  const cache = useQueryClient()
  const [needsSignIn, setNeedsSignIn] = useState(false)
  const [stage, setStage] = useState<InstallStage>('idle')
  const [errorMessage, setErrorMessage] = useState<string | null>(null)
  const { data: installedGames = [] } = useInstalledAzcadeGames()

  const matched = installedGames.find((entry) => matchesInstalledGame(game, entry))
  const installed = game.installed || Boolean(matched) || stage === 'installed'

  const install = useCallback(async () => {
    setErrorMessage(null)
    if (!signedIn || !getAuthToken()) {
      setStage('idle')
      setNeedsSignIn(true)
      return
    }

    try {
      await getApkInstaller().downloadAndInstall({
        slug: game.id,
        packageName: game.packageName,
        publishedRevisionId: game.publishedRevisionId,
        onStage: setStage,
      })
      await Promise.all([
        cache.invalidateQueries({ queryKey: INSTALLED_GAMES_QUERY_KEY }),
        cache.invalidateQueries({ queryKey: ['library'] }),
        cache.invalidateQueries({ queryKey: ['game', game.id] }),
      ])
    } catch (error) {
      if (isApkInstallerError(error) && error.code === 'INSTALL_PERMISSION_REQUIRED') {
        setStage('permissionRequired')
        setErrorMessage(null)
        return
      }
      setStage('error')
      setErrorMessage(isApkInstallerError(error) ? error.message : 'Could not install this game. Try again.')
    }
  }, [cache, game.id, game.packageName, game.publishedRevisionId, signedIn])

  const openInstallPermissionSettings = useCallback(async () => {
    return getApkInstaller().openInstallPermissionSettings()
  }, [])

  const dismissPermissionGuide = useCallback(() => {
    setStage('idle')
    setErrorMessage(null)
  }, [])

  const launch = useCallback(async () => {
    const targetPackage = matched?.packageName ?? game.packageName
    if (!targetPackage) return false
    return getApkInstaller().launchGame(targetPackage)
  }, [game.packageName, matched?.packageName])

  return {
    stage,
    needsSignIn,
    dismissSignIn: () => setNeedsSignIn(false),
    installed,
    errorMessage,
    install,
    openInstallPermissionSettings,
    dismissPermissionGuide,
    launch,
  }
}
