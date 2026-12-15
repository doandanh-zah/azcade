import {
  canonicalBodyHash,
  canonicalJSON,
  CATEGORY_IDS,
  idempotencyKey,
  initialMetadata,
  ModelError,
  patchMetadata,
  requireETag,
  resourceETag,
  THEME_KEYS,
  validateMetadata,
  validateSubmission,
} from './model.ts'
import type { MetadataOptions } from './model.ts'
function equal(actual: unknown, expected: unknown) {
  if (JSON.stringify(actual) !== JSON.stringify(expected)) {
    throw new Error('Mismatch')
  }
}
function rejects(run: () => unknown, code = 'BAD_REQUEST') {
  try {
    run()
  } catch (error) {
    if (error instanceof ModelError && error.code === code) return
    throw error
  }
  throw new Error('Expected rejection')
}
// Synthetic injected registry; these assets do not assert real approval.
const options: MetadataOptions = {
  categories: CATEGORY_IDS.map((id) => ({ id, name: id })),
  themeKeys: [...THEME_KEYS],
  assets: ['icon', 'keyArt', 'screenshot'].flatMap((kind) =>
    Array.from(
      { length: 8 },
      (_, i) => ({
        id: `${kind}${i}`,
        kind: kind as 'icon' | 'keyArt' | 'screenshot',
        url: `https://example.invalid/${kind}/${i}`,
      }),
    )
  ),
}
const image = (role: string, n = 0) => ({
  kind: 'url',
  url: `https://example.invalid/${role}/${n}`,
})
const draft = () => initialMetadata({ name: 'Game' })
const complete = () => ({
  ...draft(),
  description: 'Description',
  category: 'action',
  themeKey: 'cometCourier',
  icon: image('icon'),
  keyArt: image('keyArt'),
  screenshots: [image('screenshot')],
})
Deno.test('initial and patch exact fields, incomplete drafts and separate completeness', () => {
  equal(draft(), {
    name: 'Game',
    description: '',
    maker: null,
    category: null,
    themeKey: null,
    icon: null,
    keyArt: null,
    screenshots: [],
  })
  equal(validateMetadata(draft(), { ...options, assets: [] }), draft())
  rejects(() => validateSubmission(draft(), options))
  equal(validateSubmission(complete(), options), complete())
  rejects(() => initialMetadata({ name: 'Game', ownerId: 'injected' }))
  rejects(() => patchMetadata({ metadata: draft(), extra: true }, options))
  for (const key of Object.keys(draft())) {
    const missing = { ...draft() } as Record<string, unknown>
    delete missing[key]
    rejects(() => validateMetadata(missing, options))
    rejects(() => validateMetadata({ ...draft(), [key]: undefined }, options))
  }
  rejects(() => validateMetadata({ ...draft(), extra: null }, options))
  rejects(() =>
    validateMetadata(JSON.parse('{"__proto__":{},"name":"Game"}'), options)
  )
})
Deno.test('NFC then trim and code point bounds, controls and malformed Unicode', () => {
  equal(initialMetadata({ name: ' e\u0301 ' }).name, 'é')
  for (const n of [1, 80]) {
    equal(initialMetadata({ name: '🎮'.repeat(n) }).name, '🎮'.repeat(n))
  }
  for (
    const name of [
      '',
      ' ',
      'a'.repeat(81),
      '\nGame',
      'G\t',
      '\u0000',
      '\u007f',
      '\u0085',
      '\ud800',
      '\udc00',
    ]
  ) rejects(() => initialMetadata({ name }))
  equal(
    validateMetadata(
      { ...draft(), description: 'a\n\tb', maker: ' X ' },
      options,
    ).maker,
    'X',
  )
  equal(
    validateMetadata({ ...draft(), description: '🎮'.repeat(4000) }, options)
      .description.length,
    8000,
  )
  rejects(() =>
    validateMetadata({ ...draft(), description: 'a'.repeat(4001) }, options)
  )
  rejects(() => validateMetadata({ ...draft(), description: 'a\rb' }, options))
  for (const maker of ['', 'a'.repeat(81), 1, false]) {
    rejects(() => validateMetadata({ ...draft(), maker }, options))
  }
  equal(
    validateMetadata({ ...draft(), maker: 'a'.repeat(80) }, options).maker,
    'a'.repeat(80),
  )
})
Deno.test('approved options only, role-exact URLs, no defaults or fetching', () => {
  for (const category of CATEGORY_IDS) {
    equal(
      validateSubmission({ ...complete(), category }, options).category,
      category,
    )
  }
  for (const themeKey of THEME_KEYS) {
    equal(
      validateSubmission({ ...complete(), themeKey }, options).themeKey,
      themeKey,
    )
  }
  for (
    const themeKey of ['accentMock', 'color.game', 'cometCourier ', 'unknown']
  ) rejects(() => validateMetadata({ ...draft(), themeKey }, options))
  rejects(() => validateMetadata({ ...draft(), category: 'Action' }, options))
  rejects(() => validateSubmission(complete(), { ...options, categories: [] }))
  rejects(() => validateSubmission(complete(), { ...options, themeKeys: [] }))
  rejects(() => validateSubmission(complete(), { ...options, assets: [] }))
  for (
    const icon of [
      image('screenshot'),
      { kind: 'mock', url: image('icon').url },
      { ...image('icon'), id: 'extra' },
      { kind: 'url', url: image('icon').url + '?' },
      { kind: 'url', url: 'http://127.0.0.1/private' },
    ]
  ) rejects(() => validateMetadata({ ...draft(), icon }, options))
  rejects(() => validateMetadata({ ...draft(), screenshots: [null] }, options))
  rejects(() =>
    validateMetadata({
      ...draft(),
      screenshots: [image('screenshot'), image('screenshot')],
    }, options)
  )
  equal(
    validateMetadata({
      ...draft(),
      screenshots: Array.from({ length: 8 }, (_, n) => image('screenshot', n)),
    }, options).screenshots.length,
    8,
  )
  rejects(() =>
    validateMetadata({
      ...draft(),
      screenshots: Array.from({ length: 9 }, (_, n) => image('screenshot', n)),
    }, options)
  )
  for (
    const key of [
      'description',
      'category',
      'themeKey',
      'icon',
      'keyArt',
      'screenshots',
    ]
  ) {
    rejects(() =>
      validateSubmission({
        ...complete(),
        [key]: key === 'description' ? '' : null,
      }, options)
    )
  }
})
Deno.test('canonical ordering, JSON escaping and SHA256 before normalization', async () => {
  equal(
    canonicalJSON({ z: 1e-7, a: [true, null, -0, 'a\n'] }),
    '{"a":[true,null,0,"a\\n"],"z":1e-7}',
  )
  equal(
    canonicalJSON({ '\ue000': 1, '😀': 2, '\r': 3 }),
    '{"\\r":3,"😀":2,"":1}',
  )
  equal(
    await canonicalBodyHash({ b: 2, a: 1 }),
    await canonicalBodyHash({ a: 1, b: 2 }),
  )
  equal(
    await canonicalBodyHash({}),
    '44136fa355b3678a1146ad16f7e8649e94fb4fc21fe77e8310c060f61caaff8a',
  )
  for (
    const [a, b] of [
      [{ name: ' Game ' }, { name: 'Game' }],
      [{ name: 'é' }, { name: 'e\u0301' }],
      [[1, 2], [2, 1]],
      [{ a: null }, {}],
    ]
  ) {
    if (await canonicalBodyHash(a) === await canonicalBodyHash(b)) {
      throw new Error('Lost body identity')
    }
  }
  for (
    const value of [
      NaN,
      Infinity,
      Number.MAX_SAFE_INTEGER + 1,
      undefined,
      { a: undefined },
      '\ud800',
      new Date(),
      new Array(1),
    ]
  ) rejects(() => canonicalJSON(value))
  equal(
    canonicalJSON(JSON.parse('{"__proto__":1,"constructor":2}')),
    '{"__proto__":1,"constructor":2}',
  )
})
Deno.test('bounded ASCII operation keys and exact strong resource ETags', () => {
  for (const key of ['a', 'A09._~-', 'a'.repeat(128)]) {
    equal(idempotencyKey(key), key)
  }
  for (const key of ['', 'a'.repeat(129), 'é', '*', 'a b', 'a\n', null, 1]) {
    rejects(() => idempotencyKey(key))
  }
  const id = '01234567-89ab-cdef-0123-456789abcdef'
  const tag = resourceETag('revision', id, 1)
  equal(tag, `"revision:${id}:1"`)
  requireETag(tag, 'revision', id, 1)
  for (
    const value of [
      undefined,
      '*',
      `W/${tag}`,
      `${tag},${tag}`,
      tag.slice(1, -1),
      `"revision:${id}:01"`,
      ` ${tag}`,
    ]
  ) rejects(() => requireETag(value, 'revision', id, 1), 'CONFLICT')
  rejects(() => requireETag(tag, 'publication', id, 1), 'CONFLICT')
  rejects(() => requireETag(tag, 'revision', id, 2), 'CONFLICT')
  rejects(
    () =>
      requireETag(tag, 'revision', '11234567-89ab-cdef-0123-456789abcdef', 1),
    'CONFLICT',
  )
  for (const version of [0, -1, 1.5, Infinity, Number.MAX_SAFE_INTEGER + 1]) {
    rejects(() => resourceETag('revision', id, version))
  }
  rejects(() => resourceETag('revision', id.toUpperCase(), 1))
  equal(
    resourceETag('publication', id, Number.MAX_SAFE_INTEGER),
    `"publication:${id}:${Number.MAX_SAFE_INTEGER}"`,
  )
})
