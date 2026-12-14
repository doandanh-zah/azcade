import { Link } from 'expo-router'
import { SafeAreaView } from 'react-native-safe-area-context'
import { Text } from '@/components/ui/text'
import { colors } from '@/theme'

// Placeholder. Screens are built only from approved Figma frames (docs/DESIGN.md).
export default function HomeScreen() {
  return (
    <SafeAreaView>
      <Text variant="ui.body">Azcade Lobby</Text>
      {__DEV__ ? (
        <Link href="/dev/gallery">
          <Text variant="ui.body" color={colors.action.text}>
            Component gallery (dev only)
          </Text>
        </Link>
      ) : null}
    </SafeAreaView>
  )
}
