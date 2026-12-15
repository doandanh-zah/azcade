import { expect, it } from 'vitest'
import { createMockClient } from '@/features/data/mock/mock-client'
import { searchFilters, visibleGames } from './catalog'

it('combines a category link and a case-insensitive name, then clears filters', async () => {
  const client = createMockClient({ latencyMs: 0 })
  const search = (name: string, slug?: string) => client.searchGames(searchFilters(name, slug))
  expect(await search(' BLOOM ', 'puzzle')).toMatchObject([{ id: 'block-bloom' }])
  expect(await search('bloom', 'action')).toEqual([])
  expect(await search(' ', 'puzzle')).toHaveLength(2)
  expect(await search('', 'all')).toEqual(await client.getGames())
  expect(searchFilters('', 'invalid').category).toBeUndefined()
})

it('hides cached titles when consent is missing or revoked', async () => {
  const source = createMockClient({ latencyMs: 0 }).deviceGames
  expect(visibleGames()).toEqual([])
  await source.setEnabled(true)
  const list = await source.list()
  expect(visibleGames(list).length).toBeGreaterThan(0)
  expect(visibleGames({ ...list, enabled: false })).toEqual([])
  await source.setEnabled(false)
  expect(visibleGames(await source.list())).toEqual([])
})
