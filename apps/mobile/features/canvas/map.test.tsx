import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { cleanup, fireEvent, render } from '@testing-library/react-native'
import { afterEach, expect, it, vi } from 'vitest'
import CanvasScreen from '@/app/canvas'
import { setClient } from '../data/client'
import { createMockClient } from '../data/mock/mock-client'
import { MapView } from './map'

vi.mock('react-native-reanimated', () => ({
  useSharedValue: (value: unknown) => ({ value }),
}))
vi.mock('./art', () => ({
  worldArt: { width: 1200, height: 931 },
  cityArt: { width: 412, height: 917 },
  avatar: () => 1,
}))
vi.mock('expo-router', () => ({ useSitemap: () => null }))
vi.mock('@/components/ui/icon', () => ({ Icon: () => null }))
vi.mock('@shopify/react-native-skia', () => ({
  Canvas: () => null,
  Group: () => null,
  Circle: () => null,
  Path: () => null,
  Image: () => null,
  useImage: () => null,
  Skia: {
    XYWHRect: vi.fn(),
    PathBuilder: { Make: () => ({ addRect: vi.fn(), moveTo: () => ({ lineTo: vi.fn() }), detach: vi.fn() }) },
  },
}))
afterEach(async () => {
  await cleanup()
  setClient(undefined)
})

it('switches between pan, two fingers and one without a stray tap, then opens a pixel sheet', async () => {
  const client = createMockClient({ latencyMs: 0 })
  const lookup = vi.spyOn(client, 'getPixelInfo')
  setClient(client)
  const screen = await render(
    <QueryClientProvider client={new QueryClient()}>
      <MapView />
    </QueryClientProvider>,
  )
  await fireEvent(screen.getByTestId('canvas-frame'), 'layout', {
    nativeEvent: { layout: { width: 400, height: 600 } },
  })
  const surface = await screen.findByTestId('canvas-gestures')
  const touch = (name: string, ...xs: number[]) =>
    fireEvent(surface, name, { nativeEvent: { touches: xs.map((locationX) => ({ locationX, locationY: 300 })) } })
  await touch('responderGrant', 200)
  await touch('responderMove', 220)
  await touch('responderMove', 150, 250)
  await touch('responderMove', 100, 300)
  await touch('responderMove', 200)
  await touch('responderMove', 176)
  await touch('responderRelease')
  expect(lookup).not.toHaveBeenCalled()
  await touch('responderGrant', 200)
  await touch('responderRelease')
  expect(await screen.findByText(/^Cell /)).toBeTruthy()
  expect(lookup).toHaveBeenCalledTimes(1)
  expect(lookup).toHaveBeenCalledWith(163, 140)
  await fireEvent.press(screen.getByLabelText('Close'))
  await fireEvent.press(screen.getByLabelText('Zoom out'))
  expect(screen.queryByText('Zoom in to see pixels')).toBeNull()
  await fireEvent.press(screen.getByLabelText('Zoom out'))
  expect(screen.getByText('Zoom in to see pixels')).toBeTruthy()
})

it('shows busy, failed and empty rank states and returns to Canvas', async () => {
  const client = createMockClient({ latencyMs: 0 })
  let fail!: () => void
  const pending = new Promise<never>((_, reject) => {
    fail = () => reject(new Error('MOCK offline'))
  })
  vi.spyOn(client, 'getPlayerRanks').mockReturnValueOnce(pending).mockResolvedValueOnce([])
  setClient(client)
  const screen = await render(
    <QueryClientProvider client={new QueryClient()}>
      <CanvasScreen />
    </QueryClientProvider>,
  )
  await fireEvent.press(screen.getByText('Ranks'))
  expect(screen.getByText('All players')).toBeTruthy()
  expect(screen.queryByText('No pixels yet')).toBeNull()
  fail()
  await fireEvent.press(await screen.findByText('Retry'))
  expect(await screen.findByText('No pixels yet')).toBeTruthy()
  await fireEvent.press(screen.getByText('Open the canvas'))
  expect(screen.getByTestId('canvas-frame')).toBeTruthy()
})

it('opens painted and empty cells at the approved 7a heart coordinates', async () => {
  const client = createMockClient({ latencyMs: 0 })
  setClient(client)
  const screen = await render(
    <QueryClientProvider client={new QueryClient()}>
      <MapView />
    </QueryClientProvider>,
  )
  await fireEvent(screen.getByTestId('canvas-frame'), 'layout', {
    nativeEvent: { layout: { width: 412, height: 917 } },
  })
  const surface = await screen.findByTestId('canvas-gestures')
  async function tap(locationX: number) {
    await fireEvent(surface, 'responderGrant', { nativeEvent: { touches: [{ locationX, locationY: 183 }] } })
    await fireEvent(surface, 'responderRelease')
  }
  await tap(213)
  expect(await screen.findByText(/crimson/)).toBeTruthy()
  await fireEvent.press(screen.getByLabelText('Close'))
  await tap(225)
  expect(await screen.findByText('Nobody has sprayed this cell yet.')).toBeTruthy()
})

it('keeps pixel zoom and the same cell after a one-finger pan and return', async () => {
  const client = createMockClient({ latencyMs: 0 })
  const lookup = vi.spyOn(client, 'getPixelInfo')
  setClient(client)
  const screen = await render(
    <QueryClientProvider client={new QueryClient()}>
      <MapView />
    </QueryClientProvider>,
  )
  await fireEvent(screen.getByTestId('canvas-frame'), 'layout', {
    nativeEvent: { layout: { width: 412, height: 917 } },
  })
  const surface = await screen.findByTestId('canvas-gestures')
  const touch = (name: string, locationX: number, locationY: number) =>
    fireEvent(surface, name, { nativeEvent: { touches: [{ locationX, locationY }] } })
  await fireEvent.press(screen.getByLabelText('Zoom in'))
  for (const [fromX, fromY, toX, toY] of [
    [320, 550, 90, 360],
    [90, 360, 320, 550],
  ]) {
    await touch('responderGrant', fromX, fromY)
    await touch('responderMove', toX, toY)
    await fireEvent(surface, 'responderRelease')
    expect(screen.getByLabelText('Zoom in').props.accessibilityState.disabled).toBe(true)
  }
  expect(lookup).not.toHaveBeenCalled()
  await touch('responderGrant', 206, 460)
  await fireEvent(surface, 'responderRelease')
  expect(await screen.findByText('Cell 165, 97')).toBeTruthy()
})
