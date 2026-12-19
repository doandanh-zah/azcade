import { expect, it } from 'vitest'
import type { CanvasGrid, PlayerRank } from '../data/types'
import { decode, move, project, sortRanks } from './model'

const grid: CanvasGrid = {
  width: 256,
  height: 256,
  chunkSize: 64,
  bounds: { west: -180, south: -85, east: 180, north: 85 },
}

const sampleRanks: PlayerRank[] = [
  {
    rank: 1,
    wallet: 'Wallet1111111111111111111111111111111111111',
    displayName: 'One',
    pixelsSprayed: 30,
    isYou: false,
  },
  {
    rank: 2,
    wallet: 'Wallet2222222222222222222222222222222222222',
    displayName: 'You',
    pixelsSprayed: 20,
    isYou: true,
  },
  {
    rank: 3,
    wallet: 'Wallet3333333333333333333333333333333333333',
    displayName: 'Three',
    pixelsSprayed: 10,
    isYou: false,
  },
]

it('decodes chunk offsets and row order without confusing empty pixels with index zero', () => {
  const chunk = { cx: 2, cy: 1, pixels: Uint8Array.from([255, 0, 31, 255]) }
  const result = decode({ ...grid, chunkSize: 2 }, [chunk])
  expect(result.colors[0]).toEqual([{ x: 5, y: 2 }])
  expect(result.colors[31]).toEqual([{ x: 4, y: 3 }])
  expect(result.colors.flat()).toHaveLength(2)
  expect(result.heat).toEqual([{ x: 4.5, y: 2.5 }])
  expect(() => decode(grid, [chunk])).toThrow()
  chunk.pixels[0] = 32
  expect(() => decode({ ...grid, chunkSize: 2 }, [chunk])).toThrow()
})

it('ranks by pixels sprayed, preserving ties and the current player', () => {
  const shuffled = sampleRanks.slice().reverse()
  expect(sortRanks(shuffled)).toEqual(sampleRanks)
  expect(shuffled[0]).toEqual(sampleRanks.at(-1))
  expect(sortRanks([])).toEqual([])
  const tied = sampleRanks.map((row) => ({ ...row, pixelsSprayed: 0 }))
  expect(sortRanks([...tied].reverse())).toEqual(tied)
})

it('keeps taps aligned through a pinch and clamps a pan', () => {
  const view = { x: -80, y: -60, scale: 2 },
    from = { x: 20, y: 40 },
    to = { x: 60, y: 70 }
  const zoom = move(view, from, to, 4, grid, grid)
  expect(project(zoom, to)).toEqual(project(view, from))
  expect(move(zoom, to, { x: 999, y: 999 }, 4, grid, grid)).toEqual({ x: 0, y: 0, scale: 4 })
})
