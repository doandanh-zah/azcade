import { render } from '@testing-library/react-native'
import { View, StyleSheet } from 'react-native'
import { describe, expect, it, vi } from 'vitest'
import { Icon } from './icon'
import { colors, metrics } from '@/theme'

vi.mock('@shopify/react-native-skia', () => ({
  Canvas: ({ children, ...props }: React.ComponentProps<typeof View>) => (
    <View {...props} testID="icon-canvas">
      {children}
    </View>
  ),
  Group: ({ children }: { children: React.ReactNode }) => children,
  Path: () => null,
}))

describe('spinning icon bounds', () => {
  it.each([undefined, metrics.icon.sm])('rotates around the glyph bounds at size %s', async (size) => {
    const screen = await render(
      <View style={{ width: 300, alignItems: 'stretch' }}>
        <Icon name="spinner" color={colors.text.primary} size={size} spin />
      </View>,
    )
    const canvas = screen.getByTestId('icon-canvas')
    const bounds = StyleSheet.flatten(canvas.props.style)
    const wrapper = canvas.parent
    expect(wrapper).not.toBeNull()
    const rotation = StyleSheet.flatten(wrapper!.props.style)
    expect(rotation.width).toBe(bounds.width)
    expect(rotation.height).toBe(bounds.height)
    expect(rotation.transform).toEqual([{ rotate: '0deg' }])
  })

  it('leaves non-spinning icons directly within their parent', async () => {
    const screen = await render(
      <View testID="parent">
        <Icon name="spinner" color={colors.text.primary} />
      </View>,
    )
    expect(screen.getByTestId('icon-canvas').parent).toBe(screen.getByTestId('parent'))
  })
})
