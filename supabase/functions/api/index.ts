import { createApp, readEnvironment } from '../../../services/api/app.ts'

const environment = readEnvironment((name) => Deno.env.get(name))
Deno.serve(createApp(environment).fetch)
