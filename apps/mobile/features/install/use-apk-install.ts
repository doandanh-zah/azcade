import { useQuery, useQueryClient, type QueryClient } from '@tanstack/react-query'
import { useCallback, useEffect, useRef, useState } from 'react'
import { AccessibilityInfo, AppState, DeviceEventEmitter } from 'react-native'
import { getAuthSessionId, getAuthToken } from '@/features/data/auth-token'
import { getClient } from '@/features/data/client'
import { isClientError } from '@/features/data/client-error'
import type { Game } from '@/features/data/types'
import {
  getApkInstaller,
  subscribeInstallChanges,
  isApkInstallerError,
  type DiscoveredAzcadeGame,
  type InstallStage,
} from './apk-installer'

export const INSTALLED_GAMES_QUERY_KEY = ['installed-azcade-games'] as const

export function matchesInstalledGame(game: Pick<Game, 'id' | 'packageName'>, entry: DiscoveredAzcadeGame): boolean {
  if (entry.gameId && entry.gameId === game.id) return true
  if (game.packageName && entry.packageName && entry.packageName === game.packageName) return true
  return false
}

const installedSubscriptions = new WeakMap<QueryClient, { count: number; dispose: () => void }>()
export function useInstalledAzcadeGames() {
  const cache = useQueryClient()
  useEffect(() => {
    let subscription = installedSubscriptions.get(cache)
    if (!subscription) {
      const refresh = () => {
        void Promise.all([
          cache.invalidateQueries({ queryKey: INSTALLED_GAMES_QUERY_KEY }),
          cache.invalidateQueries({ queryKey: ['library'] }),
          cache.invalidateQueries({ queryKey: ['game'] }),
        ])
      }
      const unsubscribe = subscribeInstallChanges(refresh)
      const resume = AppState.addEventListener('change', (state) => {
        if (state === 'active') refresh()
      })
      const removal = DeviceEventEmitter.addListener('AzcadePackagesChanged', refresh)
      subscription = {
        count: 0,
        dispose: () => {
          unsubscribe()
          resume.remove()
          removal.remove()
        },
      }
      installedSubscriptions.set(cache, subscription)
    }
    subscription.count++
    const current = subscription
    return () => {
      current.count--
      if (!current.count) {
        current.dispose()
        installedSubscriptions.delete(cache)
      }
    }
  }, [cache])
  return useQuery({
    queryKey: INSTALLED_GAMES_QUERY_KEY,
    queryFn: () => getApkInstaller().queryAzcadeGames(),
    retry: false,
  })
}

/** Each failure is announced here once, so the visible `errorMessage` must not be an alert or a live region. */
export function useGameInstall(
  game: Game,
  signedIn: boolean,
  walletAddress?: string,
  invalidateSession?: (expectedSessionId: number) => void,
) {
  const cache = useQueryClient()
  const walletRef = useRef(walletAddress)
  const inFlight = useRef(false)
  const mounted = useRef(false)
  const [checkingSession, setCheckingSession] = useState(false)
  const [needsSignIn, setNeedsSignIn] = useState(false)
  const [stage, setStage] = useState<InstallStage>('idle')
  const [errorMessage, setErrorMessage] = useState<string | null>(null)
  const { data: installedGames = [] } = useInstalledAzcadeGames()

  useEffect(() => {
    walletRef.current = walletAddress
  }, [walletAddress])

  useEffect(() => {
    mounted.current = true
    return () => {
      mounted.current = false
    }
  }, [])

  const matched = installedGames.find((entry) => matchesInstalledGame(game, entry))
  const installed = Boolean(matched)

  const install = useCallback(async () => {
    if (inFlight.current) return
    setErrorMessage(null)
    const sessionId = getAuthSessionId()
    const token = getAuthToken()
    const wallet = walletRef.current
    function fail(message: string) {
      setStage('error')
      setErrorMessage(message)
      AccessibilityInfo.announceForAccessibility(message)
    }
    function requestSignIn() {
      setStage('idle')
      setNeedsSignIn(true)
    }

    if (!signedIn || !token) {
      requestSignIn()
      return
    }

    const sameSession = () => getAuthSessionId() === sessionId && getAuthToken() === token
    inFlight.current = true
    setCheckingSession(true)
    try {
      // Public catalog delivery still uses its existing contract. Revalidate the
      // current Lobby session immediately before calling the device installer.
      const player = await getClient().getPlayer()
      if (!mounted.current) return
      if (!sameSession() || wallet !== walletRef.current) {
        fail('Could not install this game. Try again.')
        return
      }
      if (wallet && player.wallet !== wallet) {
        invalidateSession?.(sessionId)
        requestSignIn()
        return
      }
      setCheckingSession(false)
      await getApkInstaller().downloadAndInstall({
        slug: game.id,
        packageName: game.packageName,
        publishedRevisionId: game.publishedRevisionId,
        onStage: (next) => {
          if (mounted.current) setStage(next)
        },
      })
      await Promise.all([
        cache.invalidateQueries({ queryKey: INSTALLED_GAMES_QUERY_KEY }),
        cache.invalidateQueries({ queryKey: ['library'] }),
        cache.invalidateQueries({ queryKey: ['game', game.id] }),
      ])
    } catch (error) {
      if (!mounted.current) return
      if (!sameSession() || wallet !== walletRef.current) {
        fail('Could not install this game. Try again.')
        return
      }
      if (isClientError(error) && (error.code === 'UNAUTHORIZED' || error.code === 'FORBIDDEN')) {
        invalidateSession?.(sessionId)
        requestSignIn()
        return
      }
      if (isApkInstallerError(error) && error.code === 'INSTALL_PERMISSION_REQUIRED') {
        setStage('permissionRequired')
        setErrorMessage(null)
        return
      }
      fail(isApkInstallerError(error) ? error.message : 'Could not install this game. Try again.')
    } finally {
      inFlight.current = false
      if (mounted.current) setCheckingSession(false)
    }
  }, [cache, game.id, game.packageName, game.publishedRevisionId, signedIn, invalidateSession])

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
    checkingSession,
    needsSignIn,
    dismissSignIn: () => setNeedsSignIn(false),
    installed,
    installedByLobby:
      (matched?.source === 'packageInstaller' || matched?.source === 'both') &&
      matched.gameId === game.id &&
      (!game.packageName || matched.packageName === game.packageName),
    errorMessage,
    install,
    openInstallPermissionSettings,
    dismissPermissionGuide,
    launch,
  }
}
