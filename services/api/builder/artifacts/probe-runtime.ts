type Read = (name: string) => string | undefined
type Executor = {
  run(credential: string, job: string): Promise<unknown>
  close(): Promise<unknown>
}
type Factory = (connection: string, root: string) => Executor
const project = 'https://tcqqicjicarycfwxbpks.supabase.co'
const prefix = '/api/internal/artifacts/'
const path =
  /^\/api\/internal\/artifacts\/capacity-probes\/([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})\/run$/
const failure = (code: string, status: number) =>
  Response.json({ error: { code, message: code } }, {
    status,
    headers: { 'Cache-Control': 'no-store' },
  })
export function createCapacityRuntime(read: Read, factory: Factory) {
  let executor: Executor | undefined
  if (
    read('AZCADE_ENV') === 'dev' && read('SOLANA_CLUSTER') === 'devnet' &&
    read('SUPABASE_URL') === project
  ) {
    try {
      const modern = read('SUPABASE_SECRET_KEYS')
      let root: unknown
      if (modern !== undefined) {
        root = JSON.parse(modern).default
        if (typeof root !== 'string' || !/^sb_secret_[\w-]{24,}$/.test(root)) {
          throw Error()
        }
      } else {
        root = read('SUPABASE_SERVICE_ROLE_KEY')
        if (
          typeof root !== 'string' ||
          !/^[\w-]+\.[\w-]+\.[\w-]{32,}$/.test(root) ||
          JSON.parse(
              atob(
                root.split('.')[1].replaceAll('-', '+').replaceAll('_', '/'),
              ),
            ).role !== 'service_role'
        ) throw Error()
      }
      const connection = read('BUILDER_DATABASE_URL')
      if (!connection) throw Error()
      executor = factory(connection, root as string)
    } catch {
      /* Keep builder runtime available; no private diagnostic output. */
    }
  }
  return {
    handle(request: Request): Promise<Response> | null {
      const url = new URL(request.url)
      if (!url.pathname.startsWith(prefix)) return null
      return (async () => {
        const match = path.exec(url.pathname)
        if (!match || request.method !== 'POST') {
          return failure('NOT_FOUND', 404)
        }
        if (request.headers.has('Origin')) return failure('FORBIDDEN', 403)
        if (url.search) return failure('BAD_REQUEST', 400)
        const auth = request.headers.get('Authorization')
        if (
          !auth ||
          !/^Bearer avw_[A-Za-z0-9_-]{42}[AEIMQUYcgkosw048]$/.test(auth)
        ) return failure('UNAUTHORIZED', 401)
        const reader = request.body?.getReader()
        let bytes = 0, text = ''
        const decoder = new TextDecoder('utf-8', { fatal: true })
        try {
          if (reader) {
            while (true) {
              const part = await reader.read()
              if (part.done) break
              bytes += part.value.length
              if (bytes > 65536) return failure('ARTIFACT_TOO_LARGE', 413)
              text += decoder.decode(
                part.value,
                { stream: true },
              )
            }
          }
          text += decoder.decode()
          const input = JSON.parse(text)
          if (
            !input || typeof input !== 'object' || Array.isArray(input) ||
            Object.keys(input).length
          ) return failure('BAD_REQUEST', 400)
        } catch {
          return failure('BAD_REQUEST', 400)
        } finally {
          await reader?.cancel()
        }
        if (!executor) return failure('PILOT_NOT_ACTIVE', 503)
        try {
          return Response.json(await executor.run(auth.slice(7), match[1]), {
            headers: { 'Cache-Control': 'no-store' },
          })
        } catch (error) {
          const code = (error as { code?: string }).code
          return failure(
            code === 'UNAUTHORIZED'
              ? 'UNAUTHORIZED'
              : code === 'CONFLICT'
              ? 'CONFLICT'
              : 'PILOT_NOT_ACTIVE',
            code === 'UNAUTHORIZED' ? 401 : code === 'CONFLICT' ? 409 : 503,
          )
        }
      })()
    },
    close: () => executor?.close() ?? Promise.resolve(),
  }
}
