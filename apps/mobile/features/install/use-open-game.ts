import { useFocusEffect } from 'expo-router'
import { useCallback, useRef, useState } from 'react'
import { AccessibilityInfo } from 'react-native'
import { getApkInstaller } from './apk-installer'

export const LAUNCH_ERROR_MESSAGE = 'Could not open this game.'

/**
 * Opens installed games from a screen, or from one row of it. Only the latest Open can set `launchError`.
 * Each failure is announced here once, so the visible message must not be an alert or a live region.
 */
export function useOpenGame() {
  const [launchError, setLaunchError] = useState(false)
  const latestOpen = useRef(0)

  // Pushed routes keep the screen mounted, so losing focus is what makes a pending Open stale.
  useFocusEffect(
    useCallback(
      () => () => {
        latestOpen.current += 1
      },
      [],
    ),
  )

  /** Clears the message and drops a pending Open, for actions that replace it. */
  function clearLaunchError() {
    latestOpen.current += 1
    setLaunchError(false)
  }

  /** Takes a package name, or a function that launches a game the caller already resolved. */
  async function launch(target: string | (() => Promise<boolean>)) {
    clearLaunchError()
    const attempt = latestOpen.current
    let opened = false
    try {
      opened = await (typeof target === 'string' ? getApkInstaller().launchGame(target) : target())
    } catch {
      // A rejected launch is reported like a refused one.
    }
    if (opened || attempt !== latestOpen.current) return
    setLaunchError(true)
    AccessibilityInfo.announceForAccessibility(LAUNCH_ERROR_MESSAGE)
  }

  return { launchError, launch, clearLaunchError }
}
