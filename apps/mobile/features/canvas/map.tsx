import { Canvas, Circle, Group, Image, Path, Skia, useImage } from '@shopify/react-native-skia'
import { useQuery } from '@tanstack/react-query'
import { useRef, useState } from 'react'
import { Modal, Pressable, StyleSheet, View, type GestureResponderEvent } from 'react-native'
import tokens from '../../../../docs/design/tokens.json'
import { Button, IconButton } from '@/components/ui/button'
import { Sheet } from '@/components/ui/chrome'
import { Icon } from '@/components/ui/icon'
import { Text } from '@/components/ui/text'
import { getClient } from '@/features/data/client'
import { isClientError } from '@/features/data/client-error'
import { TBD } from '@/features/data/types'
import { colors, metrics, radius, spacing } from '@/theme'
import { decode, move, project, shortWallet, type Camera, type Point } from './model'

const paletteKey = (n: number) => String(n).padStart(2, '0') as keyof typeof colors.canvas.palette
// Figma 0 Map layers: City cells are a quarter of the spray zoom grid.
const pixel = spacing[7],
  city = pixel / 4

// 03 Screens > 0 Map layers (MOCK, screens only). Only wire the approved PNG exports.
const mapBases: Record<string, number | null> = {
  'Map base · World (MOCK, own vector style)': null,
  'Map base · City (MOCK, own vector style)': null,
  'Map base · City, no labels (spray zoom, MOCK)': null,
}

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
  return { grid, paths, heat: art.heat, lines: lines.detach() }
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

function touches({
  nativeEvent: {
    touches: [a, b = a],
  },
}: GestureResponderEvent) {
  return {
    x: (a.locationX + b.locationX) / 2,
    y: (a.locationY + b.locationY) / 2,
    span: Math.hypot(a.locationX - b.locationX, a.locationY - b.locationY),
  }
}

function Viewport({
  frame,
  data,
}: {
  frame: { width: number; height: number }
  data: Awaited<ReturnType<typeof loadMap>>
}) {
  const { grid, paths, heat, lines } = data
  const center = { x: frame.width / 2, y: frame.height / 2 }
  const world = Math.min(frame.width / grid.width, frame.height / grid.height)
  const [view, setView] = useState<Camera>(() =>
    move({ x: 0, y: 0, scale: 1 }, heat[0] ?? { x: grid.width / 2, y: grid.height / 2 }, center, city, grid, frame),
  )
  const [cell, setCell] = useState<Point>()
  const gesture = useRef<{ start: ReturnType<typeof touches>; view: Camera; drag: boolean } | null>(null)
  function update(event: GestureResponderEvent) {
    const now = touches(event)
    const g = gesture.current
    if (!g || !!now.span !== !!g.start.span) {
      gesture.current = { start: now, view, drag: !!g || !!now.span }
      return
    }
    const { start } = g
    if (!g.drag && Math.hypot(start.x - now.x, start.y - now.y) < spacing[3]) return
    g.drag = true
    const scale = g.view.scale * (start.span ? now.span / start.span : 1)
    setView(move(g.view, start, now, Math.max(world, Math.min(pixel, scale)), grid, frame))
  }
  const overview = view.scale < city
  const base = useImage(
    overview
      ? mapBases['Map base · World (MOCK, own vector style)']
      : view.scale < pixel
        ? mapBases['Map base · City (MOCK, own vector style)']
        : mapBases['Map base · City, no labels (spray zoom, MOCK)'],
  )
  function release() {
    const g = gesture.current
    gesture.current = null
    if (!g || g.drag || overview) return
    const { x, y } = project(view, g.start)
    if (x >= 0 && y >= 0 && x < grid.width && y < grid.height) setCell({ x: Math.floor(x), y: Math.floor(y) })
  }
  const zoom = (scale: number) => setView(move(view, center, center, scale, grid, frame))
  return (
    <>
      <Canvas style={StyleSheet.absoluteFill} pointerEvents="none">
        <Group transform={[{ translateX: view.x }, { translateY: view.y }, { scale: view.scale }]}>
          {base && <Image image={base} x={0} y={0} width={grid.width} height={grid.height} fit="fill" />}
          {overview ? (
            heat.map(({ x, y }, i) => (
              <Circle key={i} cx={x} cy={y} r={spacing[3] / view.scale} color={colors.paint.accent} />
            ))
          ) : (
            <>
              {paths.map((path, i) => (
                <Path key={i} path={path} color={colors.canvas.palette[paletteKey(i)]} />
              ))}
              <Path
                path={lines}
                style="stroke"
                strokeWidth={metrics.borderWidth / view.scale}
                color={colors.map.grid}
              />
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
            onPress={() => zoom(plus ? (overview ? city : pixel) : view.scale > city ? city : world)}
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
          cell={cell}
          close={() => setCell(undefined)}
          center={() => {
            setView(
              move(
                view,
                { x: view.x + (cell.x + 0.5) * view.scale, y: view.y + (cell.y + 0.5) * view.scale },
                center,
                view.scale,
                grid,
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
