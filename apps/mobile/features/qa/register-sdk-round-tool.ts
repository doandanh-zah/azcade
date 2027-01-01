import Clipboard from '@react-native-clipboard/clipboard'
import { Alert, AppState, DevSettings } from 'react-native'
import { getAuthSessionId, getAuthToken } from '@/features/data/auth-token'
import { getClient } from '@/features/data/client'
import { createGameHandoff } from '@/features/install/handoff'
import { AZC_SUMMARY_TITLE, COPY_CODE_TITLE, createSdkRoundTool } from './sdk-round-tool'

let registered = false

/** Adds the two developer menu entries once per app run. Does nothing outside an internal QA dev build. */
export function registerSdkRoundTool(): void {
  if (!__DEV__ || process.env.EXPO_PUBLIC_INTERNAL_QA !== '1' || registered) return
  registered = true
  const tool = createSdkRoundTool({
    createHandoff: (gameSlug) => createGameHandoff(gameSlug),
    getPlayer: () => getClient().getPlayer(),
    isSignedIn: () => getAuthToken() !== null,
    getSessionId: getAuthSessionId,
    clipboard: Clipboard,
    onFocus: (listener) => void AppState.addEventListener('focus', listener),
    schedule: (callback, delayMs) => void setTimeout(callback, delayMs),
    now: Date.now,
    show: (title, message) => Alert.alert(title, message),
  })
  DevSettings.addMenuItem(COPY_CODE_TITLE, () => void tool.copyTestCode())
  DevSettings.addMenuItem(AZC_SUMMARY_TITLE, () => void tool.showSummary())
}
