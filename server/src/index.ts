import { serve } from '@hono/node-server'
import { app } from './app.ts'
import { initDb } from './db.ts'

const port = Number(process.env.PORT ?? 8787)

await initDb()
serve({ fetch: app.fetch, port }, (info) => {
  console.log(`novel-forge-server listening on http://localhost:${info.port}`)
})
