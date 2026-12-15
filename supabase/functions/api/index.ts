import { createBuilderRuntime } from '../../../services/api/builder/auth/bootstrap.ts'

import { createHostedReader } from '../../../services/api/builder/auth/hosted.ts'

const read = await createHostedReader((name) => Deno.env.get(name))
const runtime = await createBuilderRuntime(read)
try {
  const server = Deno.serve((request, info) => runtime.fetch(request, info))
  await server.finished
} finally {
  await runtime.close()
}
