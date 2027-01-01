import { expect, it, vi } from 'vitest'
import { createGameProviders, parseDetails } from './game-providers'
const source = {
  gameId: '09b6123a-9c0e-4798-ba37-da60377de2ad',
  slug: 'test',
  snapshotId: 'snapshot',
  asOf: '2026-12-31T00:00:00Z',
  availability: 'notProvided',
  deliveryFormat: 'androidApk',
  descriptionLong: null,
  copyright: null,
  supportUrl: null,
  trailer: null,
  relatedGameSlugs: null,
  awards: null,
  capabilities: {
    orientation: null,
    offlineSupported: null,
    oneHandedSupported: null,
    sessionMinutes: null,
    playModes: null,
    preferenceTags: null,
  },
  capabilitiesProvenance: null,
}
it('accepts live source-free state without turning it into errors or fake metadata', () => {
  expect(parseDetails(source, 'test')).toMatchObject({
    availability: 'notProvided',
    descriptionLong: null,
    orientation: null,
    offlineSupported: null,
    oneHandedSupported: null,
  })
  expect(() => parseDetails({ ...source, descriptionLong: 'invented' }, 'test')).toThrow()
  expect(() => parseDetails(source, 'different')).toThrow()
})
it('requires declared provenance for capabilities, preserving only approved consumed text', () => {
  const available = {
    ...source,
    availability: 'available',
    descriptionLong: 'Approved',
    capabilities: {
      ...source.capabilities,
      orientation: 'portrait',
      offlineSupported: false,
      oneHandedSupported: true,
    },
  }
  expect(() => parseDetails(available, 'test')).toThrow()
  expect(
    parseDetails(
      {
        ...available,
        capabilitiesProvenance: { source: 'publisherDeclaration', revisionId: 'revision', updatedAt: source.asOf },
      },
      'test',
    ),
  ).toMatchObject({
    revisionId: 'revision',
    descriptionLong: 'Approved',
    orientation: 'portrait',
    offlineSupported: false,
    oneHandedSupported: true,
  })
})
it('retains public HTTP failure separately from a successful missing source', async () => {
  const request = vi
    .fn<typeof fetch>()
    .mockResolvedValue(new Response(JSON.stringify({ error: { code: 'LOBBY_DATA_NOT_CONFIGURED' } }), { status: 503 }))
  await expect(createGameProviders('https://example.invalid', request).details('test')).rejects.toMatchObject({
    status: 503,
  })
  expect(request.mock.calls[0][1]).toEqual({ headers: {} })
})
