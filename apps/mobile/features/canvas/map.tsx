import { Canvas, Group, Image, Path, Skia, useImage } from '@shopify/react-native-skia'
import { useQuery } from '@tanstack/react-query'
import { useRef, useState } from 'react'
import { Modal, Pressable, StyleSheet, View, type GestureResponderEvent } from 'react-native'
import { useSharedValue } from 'react-native-reanimated'
import tokens from '../../../../docs/design/tokens.json'
import { Button, IconButton } from '@/components/ui/button'
import { Sheet } from '@/components/ui/chrome'
import { Icon } from '@/components/ui/icon'
import { Text } from '@/components/ui/text'
import { getClient } from '@/features/data/client'
import { isClientError } from '@/features/data/client-error'
import { TBD } from '@/features/data/types'
import { colors, metrics, radius, spacing } from '@/theme'
import { cityArt, worldArt } from './art'
import { decode, move, project, shortWallet, type Camera, type Point } from './model'

const paletteKey = (n: number) => String(n).padStart(2, '0') as keyof typeof colors.canvas.palette
// Figma 0 Map layers: City cells are a quarter of the spray zoom grid.
const city = spacing[7] / 4

async function loadMap() {
  const client = getClient()
  const [grid, chunks] = await Promise.all([client.getCanvasGrid(), client.getCanvasChunks()])
  const art = decode(grid, chunks)
  // One immutable path per palette color, reused across camera updates.
  const paths = art.colors.map((points) => {
    const path = Skia.PathBuilder.Make()
    points.forEach(({ x, y }) => path.addRect(Skia.XYWHRect(x, y, 1, 1)))
    return path.detach()
  })
  const lines = Skia.PathBuilder.Make()
  for (let x = 0; x <= grid.width; x++) lines.moveTo(x, 0).lineTo(x, grid.height)
  for (let y = 0; y <= grid.height; y++) lines.moveTo(0, y).lineTo(grid.width, y)
  return { grid, paths, lines: lines.detach() }
}

export function MapView() {
  const map = useQuery({ queryKey: ['canvas'], queryFn: loadMap, retry: false, structuralSharing: false })
  const [frame, setFrame] = useState({ width: 0, height: 0 })
  const offline = isClientError(map.error) && map.error.code === 'NETWORK'
  return (
    <View
      style={{ flex: 1, backgroundColor: colors.map.land }}
      testID="canvas-frame"
      onLayout={({ nativeEvent: { layout } }) => setFrame({ width: layout.width, height: layout.height })}
    >
      {map.data && frame.width > 0 && frame.height > 0 ? (
        <Viewport key={frame.width + ':' + frame.height} frame={frame} data={map.data} />
      ) : (
        <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center', gap: spacing[4] }}>
          {map.isError ? (
            <>
              <Icon name={offline ? 'offline' : 'alert'} color={colors.status.error} />
              <Text variant="ui.title">{offline ? "You're offline" : 'Could not load'}</Text>
              <Button label="Retry" onPress={() => void map.refetch()} />
            </>
          ) : (
            <Text variant="ui.body">Loading the canvas</Text>
          )}
        </View>
      )}
    </View>
  )
}

function touches({ nativeEvent: { touches: points } }: GestureResponderEvent) {
  const [a, b = a] = points
  return {
    count: points.length,
    x: (a.locationX + b.locationX) / 2,
    y: (a.locationY + b.locationY) / 2,
    span: Math.hypot(a.locationX - b.locationX, a.locationY - b.locationY),
  }
}

const cameraTransform = ({ x, y, scale }: Camera) => [{ translateX: x }, { translateY: y }, { scale }]

function Viewport({
  frame,
  data,
}: {
  frame: { width: number; height: number }
  data: Awaited<ReturnType<typeof loadMap>>
}) {
  const { grid, paths, lines } = data
  const cityBase = useImage(cityArt.base)
  const detail = useImage(cityArt.detail)
  const worldBase = useImage(worldArt.base)
  const heat = useImage(worldArt.heat)
  const origin = { x: 2 * grid.chunkSize, y: grid.chunkSize }
  const bounds = { width: cityArt.width / city, height: cityArt.height / city }
  const center = { x: frame.width / 2, y: frame.height / 2 }
  // The Figma world and city are independent mock illustrations, not real map tiles.
  const world = Math.max(1, frame.width / worldArt.width, frame.height / worldArt.height)
  const minCity = Math.max(city, frame.width / bounds.width, frame.height / bounds.height)
  const maxCity = minCity * 4
  function initial(scale: number) {
    const overview = scale < minCity
    const target = overview ? { x: 633, y: worldArt.height / 2 } : { x: bounds.width / 2, y: bounds.height / 2 }
    return move({ x: 0, y: 0, scale: 1 }, target, center, scale, overview ? worldArt : bounds, frame)
  }
  // Keep hit tests synchronous without reading UI-thread values on each move.
  const first = initial(minCity)
  const camera = useRef(first)
  const transform = useSharedValue(cameraTransform(first))
  const strokeWidth = useSharedValue(metrics.borderWidth / minCity)
  const [level, setLevel] = useState<'world' | 'city' | 'zoom' | 'pixel'>('city')
  function setView(next: Camera) {
    const previous = camera.current
    camera.current = next
    transform.value = cameraTransform(next)
    if (next.scale === previous.scale) return
    strokeWidth.value = metrics.borderWidth / next.scale
    const target =
      next.scale < minCity ? 'world' : next.scale === minCity ? 'city' : next.scale === maxCity ? 'pixel' : 'zoom'
    setLevel(target)
  }
  const [cell, setCell] = useState<Point>()
  const gesture = useRef<{ start: ReturnType<typeof touches>; view: Camera; drag: boolean } | null>(null)
  function update(event: GestureResponderEvent) {
    const now = touches(event)
    const g = gesture.current
    if (!g || g.start.count !== now.count || (now.count > 1 && (!now.span || !g.start.span))) {
      gesture.current = { start: now, view: camera.current, drag: !!g || now.count > 1 }
      return
    }
    const { start } = g
    if (!g.drag && Math.hypot(start.x - now.x, start.y - now.y) < spacing[3]) return
    g.drag = true
    const wasWorld = g.view.scale < minCity
    if (now.count === 1) {
      setView(move(g.view, start, now, g.view.scale, wasWorld ? worldArt : bounds, frame))
      return
    }
    if (now.count !== 2) return
    const ratio = now.span / start.span
    // Snap only after a deliberate pinch. The illustrations have separate coordinate systems.
    if (wasWorld ? ratio > 1.2 : g.view.scale * ratio < minCity * 0.8) {
      const next = initial(wasWorld ? minCity : world)
      gesture.current = { start: now, view: next, drag: true }
      setView(next)
    } else {
      const scale = wasWorld ? world : Math.max(minCity, Math.min(maxCity, g.view.scale * ratio))
      setView(move(g.view, start, now, scale, wasWorld ? worldArt : bounds, frame))
    }
  }
  const overview = level === 'world'
  const base = level === 'pixel' ? detail : cityBase
  function release() {
    const g = gesture.current
    gesture.current = null
    if (!g || g.drag || overview) return
    const { x, y } = project(camera.current, g.start)
    if (x >= 0 && y >= 0 && x < bounds.width && y < bounds.height) setCell({ x: Math.floor(x), y: Math.floor(y) })
  }
  function zoom(plus: boolean) {
    const view = camera.current
    if (!plus && view.scale <= minCity) return setView(initial(world))
    if (overview) return setView(initial(minCity))
    // 7c focuses the 7a heart. A manual pinch always uses the actual midpoint.
    const focus = plus && view.scale === minCity ? { x: view.x + 37.5 * minCity, y: view.y + 33 * minCity } : center
    setView(move(view, focus, center, plus ? maxCity : minCity, bounds, frame))
  }
  return (
    <>
      <Canvas style={StyleSheet.absoluteFill} pointerEvents="none">
        <Group transform={transform}>
          {overview ? (
            <>
              {worldBase && <Image image={worldBase} x={0} y={0} width={worldArt.width} height={worldArt.height} />}
              {heat && <Image image={heat} x={0} y={0} width={worldArt.width} height={worldArt.height} />}
            </>
          ) : (
            <>
              {base && <Image image={base} x={0} y={0} width={bounds.width} height={bounds.height} />}
              <Group transform={[{ translateX: -origin.x }, { translateY: -origin.y }]}>
                {paths.map((path, i) => (
                  <Path key={i} path={path} color={colors.canvas.palette[paletteKey(i)]} />
                ))}
                {(level === 'pixel' || level === 'zoom') && (
                  <Path path={lines} style="stroke" strokeWidth={strokeWidth} color={colors.map.grid} />
                )}
              </Group>
            </>
          )}
        </Group>
      </Canvas>
      <View
        style={StyleSheet.absoluteFill}
        testID="canvas-gestures"
        onStartShouldSetResponder={() => true}
        onResponderGrant={update}
        onResponderMove={update}
        onResponderRelease={release}
        onResponderTerminate={() => {
          gesture.current = null
        }}
      />
      <Text
        pointerEvents="none"
        variant="ui.caption"
        style={{ alignSelf: 'flex-start', margin: spacing[4], backgroundColor: colors.surface.default }}
      >
        Mock
      </Text>
      {overview && (
        <Text pointerEvents="none" variant="ui.bodyStrong" style={{ alignSelf: 'center' }}>
          Zoom in to see pixels
        </Text>
      )}
      <View
        style={{
          position: 'absolute',
          bottom: spacing[11] + spacing[9],
          right: spacing[5],
          backgroundColor: colors.surface.glassControl,
          borderRadius: radius.card,
        }}
      >
        {[true, false].map((plus) => (
          <Pressable
            key={String(plus)}
            accessibilityRole="button"
            accessibilityLabel={plus ? 'Zoom in' : 'Zoom out'}
            onPress={() => zoom(plus)}
            disabled={plus ? level === 'pixel' : overview}
            style={{
              minHeight: spacing.touchTargetMin,
              minWidth: spacing.touchTargetMin,
              alignItems: 'center',
              justifyContent: 'center',
            }}
          >
            <Text variant="ui.sectionTitle">{plus ? '+' : '-'}</Text>
          </Pressable>
        ))}
      </View>
      <Text
        pointerEvents="none"
        variant="ui.micro"
        style={{
          position: 'absolute',
          bottom: spacing[11] + spacing[7],
          left: spacing[4],
          backgroundColor: colors.surface.default,
        }}
      >
        Map data [TBD provider]
      </Text>
      {cell && (
        <PixelSheet
          cell={{ x: cell.x + origin.x, y: cell.y + origin.y }}
          close={() => setCell(undefined)}
          center={() => {
            const view = camera.current
            setView(
              move(
                view,
                { x: view.x + (cell.x + 0.5) * view.scale, y: view.y + (cell.y + 0.5) * view.scale },
                center,
                view.scale,
                bounds,
                frame,
              ),
            )
            setCell(undefined)
          }}
        />
      )}
    </>
  )
}

function PixelSheet({ cell, close, center }: { cell: Point; close: () => void; center: () => void }) {
  const { x, y } = cell
  const info = useQuery({ queryKey: ['pixel', x, y], queryFn: () => getClient().getPixelInfo(x, y), retry: false })
  const row = info.data
  const key = row?.color == null ? null : paletteKey(row.color)
  return (
    <Modal transparent onRequestClose={close}>
      <Pressable accessibilityLabel="Dismiss" style={{ flex: 1 }} onPress={close} />
      <Sheet>
        <View style={{ flexDirection: 'row', alignItems: 'center' }}>
          <Text variant="mono.value" style={{ flex: 1 }}>
            Cell {x}, {y}
          </Text>
          <IconButton icon="close" accessibilityLabel="Close" onPress={close} />
        </View>
        {!row ? (
          info.isError ? (
            <Button label="Retry" onPress={() => void info.refetch()} />
          ) : (
            <Text variant="ui.body">Loading</Text>
          )
        ) : key === null ? (
          <Text variant="ui.body">Nobody has sprayed this cell yet.</Text>
        ) : (
          <>
            <View style={{ width: spacing[8], height: spacing[8], backgroundColor: colors.canvas.palette[key] }} />
            <Text variant="ui.body">
              Color <Text variant="mono.value">{key}</Text> {tokens.color.canvas.palette[key].$extensions.azcade.name}
            </Text>
            <Text variant="ui.body">
              Last sprayed by{' '}
              <Text variant="mono.value">{row.lastSprayedBy ? shortWallet(row.lastSprayedBy) : TBD}</Text>
            </Text>
            <Text variant="ui.body">
              When <Text variant="mono.value">{row.sprayedAt ?? TBD}</Text>
            </Text>
          </>
        )}
        <Button label="Center" hierarchy="ghost" onPress={center} />
      </Sheet>
    </Modal>
  )
}
