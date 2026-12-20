import { Modal, StyleSheet, View } from 'react-native'
import { LeanAction, lean } from '@/components/ui/lean'
import { Text } from '@/components/ui/text'
import { colors, metrics, radius, spacing } from '@/theme'

export interface InstallPermissionSheetProps {
  visible: boolean
  gameName: string
  onOpenSettings: () => void
  onContinue: () => void
  onDismiss: () => void
}

export function InstallPermissionSheet({
  visible,
  gameName,
  onOpenSettings,
  onContinue,
  onDismiss,
}: InstallPermissionSheetProps) {
  return (
    <Modal visible={visible} transparent animationType="fade" onRequestClose={onDismiss}>
      <View style={styles.backdrop}>
        <View style={styles.card} accessibilityViewIsModal>
          <Text variant="ui.sectionTitle" color={lean.text}>
            Allow app installs
          </Text>
          <Text variant="ui.body" color={lean.muted}>
            Android needs one-time permission before AZCADE can install {gameName}.
          </Text>
          <View style={styles.steps}>
            <Text variant="ui.bodyStrong" color={lean.text}>
              1. Open Settings and find AZCADE.
            </Text>
            <Text variant="ui.bodyStrong" color={lean.text}>
              2. Turn on &quot;Allow from this source&quot;, then return here to install.
            </Text>
          </View>
          <View style={styles.actions}>
            <LeanAction label="Open Settings" primary onPress={onOpenSettings} />
            <LeanAction label="I enabled it, continue" onPress={onContinue} />
            <LeanAction label="Not now" onPress={onDismiss} />
          </View>
        </View>
      </View>
    </Modal>
  )
}

const styles = StyleSheet.create({
  backdrop: {
    flex: 1,
    backgroundColor: colors.scrim.modal,
    justifyContent: 'center',
    padding: spacing[5],
  },
  card: {
    backgroundColor: lean.panel,
    borderRadius: radius.card,
    borderWidth: metrics.borderWidth,
    borderColor: lean.secondaryBorder,
    padding: spacing[5],
    gap: spacing[4],
  },
  steps: {
    backgroundColor: lean.raised,
    borderRadius: radius.button,
    padding: spacing[4],
    gap: spacing[2],
  },
  actions: {
    gap: spacing[2],
  },
})
