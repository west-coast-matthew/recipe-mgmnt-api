import cors from 'cors'
import express, { type Express } from 'express'
import type { DataSource } from 'typeorm'
import { config } from './config'
import { errorHandler, notFound } from './middleware/error-handler'
import { apiRouter } from './routes'
import { createMediaStorage } from './services/media-storage'

export function createApp(dataSource: DataSource, storage = createMediaStorage()): Express {
  const app = express()
  const { corsOrigins } = config.server

  app.disable('x-powered-by')
  app.disable('etag')
  app.use(cors({ origin: corsOrigins.includes('*') ? true : corsOrigins }))
  app.use('/api', (_req, res, next) => {
    res.set('Cache-Control', 'no-store')
    next()
  })
  // An import may carry the whole source of a page.
  app.use('/api/recipe-imports', express.json({ limit: '10mb' }))
  app.use(express.json({ limit: '2mb' }))

  app.get('/health', async (_req, res) => {
    const ok = await dataSource.query('SELECT 1').then(() => true, () => false)
    res.status(ok ? 200 : 503).json({ status: ok ? 'ok' : 'unavailable' })
  })
  app.use('/api', apiRouter(dataSource, storage))

  app.use(notFound)
  app.use(errorHandler)
  return app
}
