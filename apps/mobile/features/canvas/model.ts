import { PALETTE_SIZE, PIXEL_EMPTY, type CanvasChunk, type CanvasGrid, type PlayerRank } from '../data/types'

export const sortRanks = (rows: PlayerRank[]) =>
  [...rows].sort((a, b) => b.pixelsSprayed - a.pixelsSprayed || a.rank - b.rank)

export type Point = { x: number; y: number }

export function decode(grid: CanvasGrid, chunks: CanvasChunk[]) {
  const { width, height, chunkSize: size } = grid
  const colors = Array.from({ length: PALETTE_SIZE }, (): Point[] => [])
  const heat: Point[] = []
  for (const { cx, cy, pixels } of chunks) {
    if (pixels.length !== size * size) throw new Error('Invalid chunk size')
    let count = 0,
      sumX = 0,
      sumY = 0
    pixels.forEach((color, i) => {
      if (color === PIXEL_EMPTY) return
      const x = cx * size + (i % size),
        y = cy * size + Math.floor(i / size)
      if (color >= PALETTE_SIZE || x < 0 || x >= width || y < 0 || y >= height) throw new Error('Invalid canvas pixel')
      colors[color].push({ x, y })
      count++
      sumX += x
      sumY += y
    })
    if (count) heat.push({ x: sumX / count, y: sumY / count })
  }
  return { colors, heat }
}

export type Camera = Point & { scale: number }
export function project(view: Camera, point: Point) {
  return { x: (point.x - view.x) / view.scale, y: (point.y - view.y) / view.scale }
}

/** Keep the same cell under the pinch midpoint, then clamp at the map edges. */
export function move(
  view: Camera,
  from: Point,
  to: Point,
  scale: number,
  grid: Pick<CanvasGrid, 'width' | 'height'>,
  frame: { width: number; height: number },
) {
  const anchor = project(view, from)
  const bound = (offset: number, extra: number) => (extra >= 0 ? extra / 2 : Math.max(extra, Math.min(0, offset)))
  return {
    x: bound(to.x - anchor.x * scale, frame.width - grid.width * scale),
    y: bound(to.y - anchor.y * scale, frame.height - grid.height * scale),
    scale,
  }
}

export const shortWallet = (wallet: string) => wallet.slice(0, 4) + '…' + wallet.slice(-4)
