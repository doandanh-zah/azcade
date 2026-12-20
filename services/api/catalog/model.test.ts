import { CatalogError, CATEGORY_IDS, createCatalog } from './model.ts'
function assert(value: boolean, message = 'assertion failed'): asserts value {
  if (!value) throw new Error(message)
}
function equal(a: unknown, b: unknown) {
  assert(JSON.stringify(a) === JSON.stringify(b))
}
function rejects(work: () => unknown, kind: CatalogError['kind']) {
  try {
    work()
  } catch (error) {
    assert(error instanceof CatalogError && error.kind === kind)
    return
  }
  throw new Error('Expected catalog rejection')
}
// Synthetic catalog fixtures, no real publisher, player or usage claims.
function game(id = 'example-puzzle', category = 'puzzle') {
  return {
    id,
    name: 'Example Puzzle',
    maker: null,
    category,
    themeKey: 'sample',
    icon: { kind: 'url', url: 'https://example.invalid/icon.png' },
    keyArt: { kind: 'url', url: 'https://example.invalid/art.png' },
    screenshots: [],
    description: 'Synthetic test game',
    azcPerRound: null,
    price: { kind: 'free' },
  }
}
Deno.test('all twelve categories remain in FE order with exact published counts', () => {
  const model = createCatalog([
    game(),
    game('second-puzzle'),
    game('example-action', 'action'),
  ], ['sample'])
  const categories = model.categories()
  equal(categories.map((entry) => entry.id), CATEGORY_IDS)
  equal(categories.map((entry) => entry.gameCount), [
    0,
    1,
    2,
    0,
    0,
    0,
    0,
    0,
    0,
    0,
    0,
    0,
  ])
  equal(
    createCatalog([], []).categories().map((entry) => entry.gameCount),
    CATEGORY_IDS.map(() => 0),
  )
})
Deno.test('search intersects exact category with trimmed case-insensitive name', () => {
  const model = createCatalog([game(), {
    ...game('other-puzzle'),
    name: 'Other Game',
  }, game('example-action', 'action')], ['sample'])
  equal(
    model.list({ text: '  EXAMPLE ', category: 'puzzle' }).map((entry) =>
      entry.id
    ),
    ['example-puzzle'],
  )
  equal(model.list({ text: '   ' }).length, 3)
  equal(model.detail('missing'), null)
  equal(model.detail('example-puzzle')?.owned, true)
})
Deno.test('query validation rejects unsupported or malformed filters', () => {
  const model = createCatalog([], [])
  for (
    const query of [null, [], { category: 'unknown' }, { text: 1 }, {
      installed: true,
    }, { page: 1 }]
  ) rejects(() => model.list(query), 'invalidQuery')
})
Deno.test('invalid source never produces partial data or guessed defaults', () => {
  const cases: unknown[] = [
    null,
    {},
    [game(), game()],
    [{ ...game(), category: 'unknown' }],
    [{ ...game(), themeKey: 'unapproved' }],
    [{ ...game(), azcPerRound: Number.MAX_SAFE_INTEGER + 1 }],
    [{ ...game(), paintPerRound: 10 }],
    [{ ...game(), maker: undefined }],
    [{ ...game(), icon: { kind: 'mock', key: 'fixture' } }],
    [{ ...game(), keyArt: { kind: 'url', url: 'javascript:alert(1)' } }],
    [{ ...game(), price: undefined }],
    [{ ...game(), price: { kind: 'unknown' } }],
    [{ ...game(), owned: true }],
    [{ ...game(), installed: true }],
  ]
  for (const source of cases) {
    rejects(() => createCatalog(source, ['sample']), 'invalidSource')
  }
})
Deno.test('paid listings and libraries fail closed until policy is approved', () => {
  for (const currency of ['SOL', 'USDC', 'unknown']) {
    rejects(
      () =>
        createCatalog([{
          ...game(),
          price: { kind: 'paid', currency, amount: '1' },
        }], ['sample']),
      'paidBlocked',
    )
  }
  // Free availability never fills Library, and an empty upstream catalog does not prove entitlements.
  rejects(() => createCatalog([game()], ['sample']).library(), 'paidBlocked')
  rejects(() => createCatalog([], []).library(), 'paidBlocked')
})
Deno.test('returned data and source data cannot mutate future reads', () => {
  const input = game()
  const model = createCatalog([input], ['sample'])
  input.name = 'Changed upstream'
  const result = model.list()[0]
  result.icon.url = 'https://example.invalid/changed.png'
  result.name = 'Changed response'
  equal(model.detail(input.id)?.name, 'Example Puzzle')
  equal(model.detail(input.id)?.icon.url, 'https://example.invalid/icon.png')
  equal(Object.hasOwn(result, 'installed'), false)
})
Deno.test('legacy paintPerRound source key is accepted and mapped to azcPerRound', () => {
  const { azcPerRound: _, ...rest } = game()
  const model = createCatalog([{ ...rest, paintPerRound: 15 }], ['sample'])
  equal(model.detail('example-puzzle')?.azcPerRound, 15)
})
