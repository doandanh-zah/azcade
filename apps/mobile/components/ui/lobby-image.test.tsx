import { cleanup, render } from '@testing-library/react-native'
import { afterEach, expect, it, vi } from 'vitest'
import { Image } from './lobby-image'

vi.mock('expo-image', () => ({ Image: 'ExpoImage' }))

afterEach(cleanup)

it('keeps bundled resources out of the persistent Android image cache even when an ID is reused', async () => {
  const screen = await render(<Image testID="local" source={7} cachePolicy="disk" contentFit="contain" />)
  expect(screen.getByTestId('local').props).toMatchObject({ source: 7, cachePolicy: 'memory', contentFit: 'contain' })
})

it('preserves remote artwork caching and SVG tint props', async () => {
  const remote = { uri: 'https://example.invalid/cover.png' }
  const screen = await render(<Image testID="art" source={remote} />)
  expect(screen.getByTestId('art').props.cachePolicy).toBeUndefined()
  await screen.rerender(<Image testID="art" source={remote} cachePolicy="disk" />)
  expect(screen.getByTestId('art').props.cachePolicy).toBe('disk')
  const svgVariables = { '--active': 'currentColor' }
  await screen.rerender(<Image testID="art" source={8} svgVariables={svgVariables} />)
  expect(screen.getByTestId('art').props).toMatchObject({ source: 8, cachePolicy: 'memory', svgVariables })
})
