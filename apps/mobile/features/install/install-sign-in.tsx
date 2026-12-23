import { useRef } from 'react'
import { Modal } from 'react-native'
import { useSession } from '@/features/auth/session'
import { SignIn } from '@/features/auth/sign-in-screen'

/** Reuses screen 23. The mounted caller owns the catalog context and return action. */
export function InstallSignIn({ onClose, onAuthenticated }: { onClose: () => void; onAuthenticated: () => void }) {
  const { enter } = useSession()
  const dismissBlocked = useRef(false)

  function close() {
    if (!dismissBlocked.current) onClose()
  }

  return (
    <Modal visible testID="install-sign-in-modal" onRequestClose={close} animationType="slide">
      <SignIn
        enter={async (mode) => {
          await enter(mode, { deferDeviceConsent: true })
          onAuthenticated()
        }}
        onBrowse={close}
        onDismissBlockedChange={(blocked) => {
          dismissBlocked.current = blocked
        }}
      />
    </Modal>
  )
}
