import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { cleanup, fireEvent, render } from '@testing-library/react-native'
import { afterEach, expect, it, vi } from 'vitest'
import { setClient } from '../data/client'
import { PIXEL_EMPTY, type AzcadeClient, type CanvasGrid } from '../data/types'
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

const grid: CanvasGrid = {
  width: 256,
  height: 256,
  chunkSize: 64,
  bounds: { west: -180, south: -85, east: 180, north: 85 },
}

function makeCanvasClient(): AzcadeClient {
  const pixels = new Uint8Array(64 * 64).fill(PIXEL_EMPTY)
  return {
    getCanvasGrid: vi.fn(async () => grid),
    getCanvasChunks: vi.fn(async () => [{ cx: 0, cy: 0, pixels }]),
    getPixelInfo: vi.fn(async (x: number, y: number) => ({
      x,
      y,
      color: null,
      lastSprayedBy: null,
      sprayedAt: null,
    })),
  } as unknown as AzcadeClient
}

afterEach(async () => {
  await cleanup()
  setClient(undefined)
})

it('switches between pan, two fingers and one without a stray tap, then opens a pixel sheet', async () => {
  const client = makeCanvasClient()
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
  await fireEvent.press(screen.getByLabelText('Close'))
  await fireEvent.press(screen.getByLabelText('Zoom out'))
  expect(screen.queryByText('Zoom in to see pixels')).toBeNull()
  await fireEvent.press(screen.getByLabelText('Zoom out'))
  expect(screen.getByText('Zoom in to see pixels')).toBeTruthy()
})
