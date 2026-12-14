import type { ReactNode } from 'react'
import { StyleSheet, View } from 'react-native'
import { spacing } from '@/theme'

/**
 * A bottom row with an icon and a button: the icon (or other leading content) goes left and the
 * button right, bottom aligned (docs/DESIGN.md rules, Media card 2 column).
 */
export function ActionRow({ leading, action }: { leading: ReactNode; action: ReactNode }) {
  return (
    <View style={styles.row}>
      <View style={styles.leading}>{leading}</View>
      {action}
    </View>
  )
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', alignItems: 'flex-end', gap: spacing[4] },
  leading: { flex: 1, flexDirection: 'row', alignItems: 'flex-end' },
})
