import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { cleanup, fireEvent, render, within } from '@testing-library/react-native'
import { router } from 'expo-router'
import { afterEach, expect, it, vi } from 'vitest'
import Categories from '@/app/categories'
import Library from '@/app/library'
import Search from '@/app/search'
import { setClient } from '@/features/data/client'
import { createMockClient } from '@/features/data/mock/mock-client'

const params = vi.hoisted(() => ({ slug: '' }))
vi.mock('@/components/ui/icon', () => ({ Icon: () => null }))
vi.mock('expo-image', () => ({ Image: () => null }))
vi.mock('expo-router', () => ({
  router: { push: vi.fn(({ params: next }) => Object.assign(params, next)) },
  useFocusEffect: () => undefined,
  useLocalSearchParams: () => params,
}))

afterEach(async () => {
  await cleanup()
  setClient(undefined)
  params.slug = ''
  vi.clearAllMocks()
})

it('routes from Categories through filtered Search into the selected game', async () => {
  setClient(createMockClient({ latencyMs: 0 }))
  const cache = new QueryClient()
  const screen = await render(
    <QueryClientProvider client={cache}>
      <Categories />
    </QueryClientProvider>,
  )
  await fireEvent.press(await screen.findByText('Action'))
  expect(router.push).toHaveBeenCalledWith({ pathname: '/search', params: { slug: 'action' } })
  await screen.rerender(
    <QueryClientProvider client={cache}>
      <Search />
    </QueryClientProvider>,
  )
  const row = await screen.findByLabelText(/^Ember Run,/)
  expect(screen.queryByText('Block Bloom')).toBeNull()
  await fireEvent.press(within(row).getByText('View'))
  expect(router.push).toHaveBeenLastCalledWith({ pathname: '/game', params: { slug: 'ember-run' } })
})

it('offers Play from Library after buying a paid game without installing it', async () => {
  const client = createMockClient({ latencyMs: 0 })
  setClient(client)
  const cache = new QueryClient()
  const screen = await render(
    <QueryClientProvider client={cache}>
      <Library />
    </QueryClientProvider>,
  )
  await screen.findByText('Block Bloom')
  expect(screen.queryByText('Ember Run')).toBeNull()
  const quote = await client.quotePurchase('ember-run')
  await client.confirmPurchase(quote.quoteId)
  await cache.invalidateQueries({ queryKey: ['library'] })
  const row = await screen.findByLabelText(/^Ember Run,/)
  await fireEvent.press(within(row).getByText('Play'))
  expect(router.push).toHaveBeenCalledWith({ pathname: '/game', params: { slug: 'ember-run' } })
})
