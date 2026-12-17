import { createBuilderRuntime } from '../../../services/api/builder/auth/bootstrap.ts'

import { createHostedReader } from '../../../services/api/builder/auth/hosted.ts'

import { createCapacityProbe } from '../../../services/api/builder/artifacts/probe.ts'
import { createCapacityRuntime } from '../../../services/api/builder/artifacts/probe-runtime.ts'

const read = await createHostedReader((name) => Deno.env.get(name))
const runtime = await createBuilderRuntime(read)
const capacity = createCapacityRuntime(read, createCapacityProbe)
try {
  const server = Deno.serve((request, info) =>
    capacity.handle(request) ?? runtime.fetch(request, info)
  )
  await server.finished
} finally {
  await Promise.allSettled([capacity.close(), runtime.close()])
}
