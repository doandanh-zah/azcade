import { useState } from 'react'
import { Image, Modal, ScrollView, View } from 'react-native'
import { SafeAreaView } from 'react-native-safe-area-context'
import { ButtonPair } from '@/components/ui/button'
import { Sheet } from '@/components/ui/chrome'
import { Icon } from '@/components/ui/icon'
import { Text } from '@/components/ui/text'
import { colors, metrics, spacing } from '@/theme'

const notes = [
  ['shield', 'The list stays on your phone. It is never uploaded.'],
  ['check', 'We only read which games are installed, never the data inside them.'],
  ['paint', 'Device games do not earn $AZC rewards. Only AZCADE games do.'],
] as const

export function DeviceGamesSheet({ onChoice }: { onChoice: (enabled: boolean) => Promise<void> }) {
  const [busy, setBusy] = useState(false)
  const [failed, setFailed] = useState(false)
  async function choose(enabled: boolean) {
    if (busy) return
    setBusy(true)
    try {
      await onChoice(enabled)
    } catch {
      setFailed(true)
      setBusy(false)
    }
  }
  return (
    <Modal transparent onRequestClose={() => choose(false)}>
      <SafeAreaView style={{ flex: 1, backgroundColor: colors.scrim.modal }} edges={['top']}>
        <ScrollView contentContainerStyle={{ flexGrow: 1, justifyContent: 'flex-end' }}>
          <Sheet>
            <View style={{ alignItems: 'center', gap: spacing[5] }}>
              {/* Figma 2255:6727 at its native dimensions. */}
              <Image testID="device-games-phone" source={require('../../assets/auth/phone.png')} resizeMode="contain" />
              <Text variant="ui.sectionTitle">Show games on this device</Text>
              <Text variant="ui.body" color={colors.text.muted} style={{ textAlign: 'center' }}>
                See the games already on your phone next to your AZCADE games, in Library and Continue playing.
              </Text>
            </View>
            {notes.map(([name, note]) => (
              <View key={name} style={{ flexDirection: 'row', gap: spacing[4] }}>
                <Icon
                  name={name}
                  size={metrics.icon.lg}
                  color={name === 'paint' ? colors.paint.text : colors.action.text}
                />
                <Text variant="ui.bodyStrong" style={{ flex: 1 }}>
                  {note}
                </Text>
              </View>
            ))}
            <Text variant="ui.caption" style={{ textAlign: 'center' }} color={colors.text.muted}>
              You can change this anytime in Settings.
            </Text>
            {failed && (
              <View style={{ flexDirection: 'row', gap: spacing[3] }}>
                <Icon name="alert" color={colors.status.error} />
                <Text variant="ui.body" accessibilityRole="alert">
                  Could not save. Try again.
                </Text>
              </View>
            )}
            <ButtonPair
              primary={{ label: 'Allow', disabled: busy, onPress: () => choose(true) }}
              secondary={{ label: 'Not now', disabled: busy, onPress: () => choose(false) }}
            />
          </Sheet>
        </ScrollView>
      </SafeAreaView>
    </Modal>
  )
}
