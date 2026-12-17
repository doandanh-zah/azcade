const base = 'https://tcqqicjicarycfwxbpks.supabase.co/functions/v1/api'
const slot = 'AZCADE_PRIVATE_PROBE_CREDENTIAL'
export function capacityEvidence(value: unknown) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    throw Error('Invalid evidence')
  }
  const r = value as Record<string, unknown>
  const keys = [
    'outcome',
    'observedCap',
    'statusB',
    'bytesB',
    'statusOver',
    'bytesOver',
  ]
  const extended = Object.hasOwn(r, 'effectiveStatusOver') ||
    Object.hasOwn(r, 'errorCodeOver')
  if (extended) keys.push('effectiveStatusOver', 'errorCodeOver')
  if (
    Object.keys(r).length !== keys.length ||
    !keys.every((k) => Object.hasOwn(r, k)) ||
    (typeof r.outcome !== 'string' ||
      !['verified', 'failed', 'unknown'].includes(r.outcome))
  ) throw Error('Invalid evidence')
  if (
    extended && r.errorCodeOver !== null &&
    (typeof r.errorCodeOver !== 'string' ||
      !['EntityTooLarge', 'NoSuchKey'].includes(r.errorCodeOver))
  ) throw Error('Invalid error code')
  for (const k of keys.slice(1).filter((k) => k !== 'errorCodeOver')) {
    if (
      r[k] !== null &&
      (!Number.isSafeInteger(r[k]) || Number(r[k]) < 0 ||
        Number(r[k]) > 536870912)
    ) throw Error('Invalid evidence')
  }
  if (
    r.outcome === 'verified' &&
    (!Number.isSafeInteger(r.observedCap) || Number(r.observedCap) < 1 ||
      r.bytesB !== r.observedCap || Number(r.statusB) < 200 ||
      Number(r.statusB) > 299 ||
      (extended
        ? (![400, 413].includes(Number(r.statusOver)) ||
          r.effectiveStatusOver !== 413 || r.errorCodeOver !== 'EntityTooLarge')
        : r.statusOver !== 413) ||
      r.bytesOver !== 0)
  ) throw Error('Invalid verified evidence')
  return r
}
export async function hostedCapacity(options: {
  api: string
  cap: number
  receipt: string
}, io: {
  env: {
    get(name: string): string | undefined
    set(name: string, value: string): void
    delete(name: string): void
  }
  emit(value: unknown): void
  ready(): Promise<string>
  fetch: typeof fetch
  save(path: string, value: string): Promise<void>
}) {
  if (
    options.api !== base || !Number.isSafeInteger(options.cap) ||
    options.cap < 1 || options.cap > 52428800 ||
    !options.receipt.startsWith('/Volumes/') ||
    options.receipt.includes('/../') || io.env.get(slot) !== undefined
  ) throw Error('Invalid operator configuration')
  const raw = 'avw_' +
    btoa(String.fromCharCode(...crypto.getRandomValues(new Uint8Array(32))))
      .replaceAll('+', '-').replaceAll('/', '_').replaceAll('=', '')
  const workerId = crypto.randomUUID(), jobId = crypto.randomUUID()
  const digest = [
    ...new Uint8Array(
      await crypto.subtle.digest('SHA-256', new TextEncoder().encode(raw)),
    ),
  ].map((v) => v.toString(16).padStart(2, '0')).join('')
  io.env.set(slot, raw)
  try {
    io.emit({
      workerId,
      jobId,
      credentialHash: digest,
      capBytes: options.cap,
      projectRef: 'tcqqicjicarycfwxbpks',
      bucket: 'azcade-private-apk-dev',
    })
    if (await io.ready() !== 'ready') throw Error('Operator cancelled')
    const response = await io.fetch(
      `${base}/internal/artifacts/capacity-probes/${jobId}/run`,
      {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${io.env.get(slot)}`,
          'Content-Type': 'application/json',
        },
        body: '{}',
        credentials: 'omit',
        redirect: 'error',
        signal: AbortSignal.timeout(120000),
      },
    )
    if (!response.ok) {
      await response.body?.cancel()
      throw Error('Capacity request unavailable')
    }
    const reader = response.body?.getReader()
    if (!reader) throw Error('Missing receipt')
    let bytes = 0, text = ''
    try {
      while (true) {
        const part = await reader.read()
        if (part.done) break
        bytes += part.value.length
        if (bytes > 4096) throw Error('Invalid receipt')
        text += new TextDecoder().decode(part.value)
      }
    } finally {
      await reader.cancel()
    }
    const evidence = capacityEvidence(JSON.parse(text))
    if (
      evidence.outcome === 'verified' && evidence.observedCap !== options.cap
    ) throw Error('Wrong measured cap')
    await io.save(
      options.receipt,
      JSON.stringify({ workerId, jobId, capBytes: options.cap, evidence }),
    )
    io.emit({ jobId, evidence })
  } finally {
    io.env.delete(slot)
  }
}
if (import.meta.main) {
  try {
    const [api, cap, receipt] = Deno.args
    const root = await Deno.realPath(Deno.env.get('AZCADE_SSD_ROOT') ?? '')
    const parent = await Deno.realPath(
      receipt.slice(0, receipt.lastIndexOf('/')),
    )
    if (
      !root.startsWith('/Volumes/') ||
      (parent !== root && !parent.startsWith(root + '/'))
    ) throw Error('Receipt must stay on SSD')
    await hostedCapacity({ api, cap: Number(cap), receipt }, {
      env: Deno.env,
      emit: (v) => console.log(JSON.stringify(v)),
      ready: async () => {
        const bytes = new Uint8Array(64)
        const count = await Deno.stdin.read(bytes)
        return new TextDecoder().decode(bytes.subarray(0, count ?? 0)).trim()
      },
      fetch,
      save: async (path, value) => {
        const file = await Deno.open(path, {
          write: true,
          createNew: true,
          mode: 0o600,
        })
        try {
          const bytes = new TextEncoder().encode(value)
          let written = 0
          while (written < bytes.length) {
            written += await file.write(bytes.subarray(written))
          }
        } finally {
          file.close()
        }
      },
    })
  } catch {
    console.error(
      'Capacity acceptance unavailable. Reconcile the same job; do not retry automatically.',
    )
    Deno.exitCode = 1
  }
}
