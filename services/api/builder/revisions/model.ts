/** Private intake DTOs. These do not establish artifact or publication approval. */
export type UrlImage = { kind: 'url'; url: string }
export type DraftMetadata = {
  name: string
  description: string
  maker: string | null
  category: string | null
  themeKey: string | null
  icon: UrlImage | null
  keyArt: UrlImage | null
  screenshots: UrlImage[]
}
export type Failure = { code: string; message: string }
export type Artifact = {
  id: string
  byteLength: number | null
  sha256: string | null
  packageName: string | null
  versionName: string | null
  versionCode: number | null
  signingCertificateSha256: string | null
  validationStatus: 'pending' | 'passed' | 'failed'
  failure: Failure | null
}
export type Feedback = {
  id: string
  revisionId: string
  message: string
  createdAt: string
}
export type Review = {
  state: 'draft' | 'inReview' | 'changesRequested' | 'rejected' | 'approved'
  feedback: Feedback[]
  decisionId: string | null
}
export type ReviewDecision = {
  id: string
  revisionId: string
  outcome: 'approve' | 'requestChanges' | 'reject'
  feedback: Feedback[]
  createdAt: string
}
export type ReviewHistory = { review: Review; decisions: ReviewDecision[] }
export type Publication = {
  id: string
  version: number
  state: 'publishing' | 'failed' | 'live' | 'withdrawn'
  revisionId: string
  destination: {
    kind: 'azcadeApk'
    artifactId: string
    publishedRevisionId: string
  } | null
  updatedAt: string
  failure: Failure | null
}
export type RevisionR2Artifact = {
  id: string
  byteLength: number
  sha256: string
  status: 'uploaded'
  confirmedAt: string
}
export type Revision = {
  id: string
  gameId: string
  predecessorRevisionId: string | null
  version: number
  metadata: DraftMetadata
  artifact: Artifact | null
  r2Artifact: RevisionR2Artifact | null
  review: Review
  publication: Publication | null
  submittedAt: string | null
  createdAt: string
}
export type GameRecord = {
  id: string
  ownerId: string
  slug: string
  draftRevisionId: string | null
  publishedRevisionId: string | null
  updatedAt: string
}
export type MetadataOptions = {
  categories: { id: string; name: string }[]
  themeKeys: string[]
  assets: { id: string; kind: 'icon' | 'keyArt' | 'screenshot'; url: string }[]
}
export const CATEGORY_IDS = [
  'gameFi',
  'action',
  'puzzle',
  'adventure',
  'casual',
  'strategy',
  'racing',
  'sports',
  'card',
  'board',
  'multiplayer',
  'retro',
] as const
export const THEME_KEYS = [
  'cometCourier',
  'blockBloom',
  'orbitHop',
  'emberRun',
  'tideTiles',
  'runeRunner',
] as const
export class ModelError extends Error {
  constructor(readonly code: 'BAD_REQUEST' | 'CONFLICT') {
    super(code)
  }
}
function bad(): never {
  throw new ModelError('BAD_REQUEST')
}
function object(value: unknown): Record<string, unknown> {
  if (
    !value || typeof value !== 'object' || Array.isArray(value) ||
    ![Object.prototype, null].includes(Object.getPrototypeOf(value))
  ) bad()
  return value as Record<string, unknown>
}
function exact(value: unknown, keys: string[]): Record<string, unknown> {
  const record = object(value)
  if (
    Object.keys(record).length !== keys.length ||
    keys.some((key) => !Object.hasOwn(record, key))
  ) bad()
  return record
}
function text(
  value: unknown,
  min: number,
  max: number,
  multiline = false,
): string {
  if (
    typeof value !== 'string' ||
    /[\uD800-\uDBFF](?![\uDC00-\uDFFF])|(?<![\uD800-\uDBFF])[\uDC00-\uDFFF]/u
      .test(value)
  ) bad()
  // Reject controls before trim so surrounding controls cannot disappear.
  if (
    [...value].some((char) =>
      /\p{Cc}/u.test(char) &&
      !(multiline && (char === '\n' || char === '\t'))
    )
  ) bad()
  const normalized = value.normalize('NFC').trim()
  if ([...normalized].length < min || [...normalized].length > max) bad()
  return normalized
}
/** options must already be maintainer-approved and filtered for the authenticated owner. */
export function validateMetadata(
  value: unknown,
  options: MetadataOptions,
  complete = false,
): DraftMetadata {
  const m = exact(value, [
    'name',
    'description',
    'maker',
    'category',
    'themeKey',
    'icon',
    'keyArt',
    'screenshots',
  ])
  function selection(
    value: unknown,
    allowed: readonly string[],
    available: string[],
  ): string | null {
    if (value === null && !complete) return null
    if (
      typeof value !== 'string' || !allowed.includes(value) ||
      !available.includes(value)
    ) bad()
    return value
  }
  function image(
    value: unknown,
    role: 'icon' | 'keyArt' | 'screenshot',
  ): UrlImage | null {
    if (value === null && !complete && role !== 'screenshot') return null
    const i = exact(value, ['kind', 'url'])
    if (
      i.kind !== 'url' || typeof i.url !== 'string' ||
      !options.assets.some((a) => a.kind === role && a.url === i.url)
    ) bad()
    return { kind: 'url', url: i.url }
  }
  if (
    !Array.isArray(m.screenshots) || m.screenshots.length > 8 ||
    (complete && m.screenshots.length === 0)
  ) bad()
  const screenshots = m.screenshots.map((i) =>
    image(i, 'screenshot') as UrlImage
  )
  if (new Set(screenshots.map((i) => i.url)).size !== screenshots.length) bad()
  return {
    name: text(m.name, 1, 80),
    description: text(m.description, complete ? 1 : 0, 4000, true),
    maker: m.maker === null ? null : text(m.maker, 1, 80),
    category: selection(
      m.category,
      CATEGORY_IDS,
      options.categories.map((c) => c.id),
    ),
    themeKey: selection(m.themeKey, THEME_KEYS, options.themeKeys),
    icon: image(m.icon, 'icon'),
    keyArt: image(m.keyArt, 'keyArt'),
    screenshots,
  }
}
export function validateSubmission(
  value: unknown,
  options: MetadataOptions,
): DraftMetadata {
  return validateMetadata(value, options, true)
}
export function initialMetadata(body: unknown): DraftMetadata {
  return {
    name: text(exact(body, ['name']).name, 1, 80),
    description: '',
    maker: null,
    category: null,
    themeKey: null,
    icon: null,
    keyArt: null,
    screenshots: [],
  }
}
export function patchMetadata(
  body: unknown,
  options: MetadataOptions,
): DraftMetadata {
  return validateMetadata(exact(body, ['metadata']).metadata, options)
}
export function idempotencyKey(value: unknown): string {
  if (typeof value !== 'string' || !/^[A-Za-z0-9._~-]{1,128}$/.test(value)) {
    bad()
  }
  return value
}
export function resourceETag(
  type: 'revision' | 'publication',
  id: string,
  version: number,
): string {
  if (
    !['revision', 'publication'].includes(type) ||
    !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(
      id,
    ) ||
    !Number.isSafeInteger(version) || version < 1
  ) bad()
  return `"${type}:${id}:${version}"`
}
export function requireETag(
  value: unknown,
  type: 'revision' | 'publication',
  id: string,
  version: number,
): void {
  if (value !== resourceETag(type, id, version)) {
    throw new ModelError('CONFLICT')
  }
}
/** RFC 8785 ordering and ECMAScript serialization, without semantic text normalization. */
export function canonicalJSON(value: unknown): string {
  if (value === null || typeof value === 'boolean') return JSON.stringify(value)
  if (typeof value === 'string') {
    // Check well-formed Unicode, but retain original text and controls for JSON escaping.
    if (!value.isWellFormed()) bad()
    return JSON.stringify(value)
  }
  if (typeof value === 'number') {
    if (
      !Number.isFinite(value) ||
      (Number.isInteger(value) && !Number.isSafeInteger(value))
    ) bad()
    return JSON.stringify(value)
  }
  if (Array.isArray(value)) {
    if (Object.keys(value).length !== value.length) bad()
    return '[' + Array.from(value, canonicalJSON).join(',') + ']'
  }
  const record = object(value)
  return '{' +
    Object.keys(record).sort().map((key) =>
      canonicalJSON(key) + ':' + canonicalJSON(record[key])
    ).join(',') + '}'
}
export async function canonicalBodyHash(value: unknown): Promise<string> {
  const digest = await crypto.subtle.digest(
    'SHA-256',
    new TextEncoder().encode(canonicalJSON(value)),
  )
  return [...new Uint8Array(digest)].map((byte) =>
    byte.toString(16).padStart(2, '0')
  ).join('')
}
