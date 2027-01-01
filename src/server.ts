import 'reflect-metadata'
import { createApp } from './app'
import { config } from './config'
import dataSource from './data-source'

async function main() {
  const { db, server } = config
  console.info(`[api] connecting to ${db.type} at ${db.host}:${db.port}/${db.database}`)
  await dataSource.initialize()

  const httpServer = createApp(dataSource).listen(server.port, server.host, (error) => {
    if (error) {
      console.error('[api] failed to listen:', error)
      process.exit(1)
    }
    console.info(`[api] listening on http://${server.host}:${server.port}`)
  })

  // Node's default of 5 minutes per request is too short for a large video on a slow network.
  httpServer.requestTimeout = 60 * 60_000

  const shutdown = (signal: string) => {
    console.info(`[api] ${signal} received, shutting down`)
    httpServer.close(() => {
      dataSource.destroy().finally(() => process.exit(0))
    })
  }
  process.on('SIGINT', () => shutdown('SIGINT'))
  process.on('SIGTERM', () => shutdown('SIGTERM'))
}

main().catch((error) => {
  console.error('[api] failed to start:', error)
  process.exit(1)
})
