import { useFocusEffect } from 'expo-router'
import { useCallback, useRef, useState } from 'react'
import { AccessibilityInfo } from 'react-native'
import { getApkInstaller } from './apk-installer'

export const LAUNCH_ERROR_MESSAGE = 'Could not open this game.'

/**
 * Opens installed games from a screen that lists several. Only the latest Open can set `launchError`.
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

  async function launch(packageName: string) {
    const attempt = ++latestOpen.current
    setLaunchError(false)
    let opened = false
    try {
      opened = await getApkInstaller().launchGame(packageName)
    } catch {
      // A rejected launch is reported like a refused one.
    }
    if (opened || attempt !== latestOpen.current) return
    setLaunchError(true)
    AccessibilityInfo.announceForAccessibility(LAUNCH_ERROR_MESSAGE)
  }

  return { launchError, launch }
}
