import { createBuilderRuntime } from '../../../services/api/builder/auth/bootstrap.ts'

const runtime = await createBuilderRuntime((name) => Deno.env.get(name))
try {
  const server = Deno.serve((request, info) => runtime.fetch(request, info))
  await server.finished
} finally {
  await runtime.close()
}
