import { expect, it } from 'vitest'
import { createMockClient } from '../data/mock/mock-client'
import { MOCK_CANVAS_GRID as grid } from '../data/mock/fixtures'
import { decode, move, project, sortRanks } from './model'

it('decodes MOCK chunk offsets and row order without confusing empty pixels with index zero', () => {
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
it('ranks by pixels sprayed, preserving ties and the mock player', async () => {
  const rows = await createMockClient().getPlayerRanks()
  const shuffled = rows.slice().reverse()
  expect(sortRanks(shuffled)).toEqual(rows)
  expect(shuffled[0]).toEqual(rows.at(-1))
  expect(sortRanks([])).toEqual([])
  const tied = rows.map((row) => ({ ...row, pixelsSprayed: 0 }))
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
