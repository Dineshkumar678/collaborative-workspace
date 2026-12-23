import { Pool } from 'pg'
import fastifyStatic from '@fastify/static'
import { fileURLToPath } from 'node:url'
import { createApp } from './app.js'
import { postgresAccounts } from './postgres.js'

if (!process.env.PGHOST || !process.env.PGDATABASE || !process.env.PGUSER)
  throw new Error('Set PGHOST, PGDATABASE and PGUSER before starting the server.')

const db = new Pool({ max: 4, connectionTimeoutMillis: 10000 })
db.on('error', error => console.error('Idle PostgreSQL connection failed', error.message))
const secure = Boolean(process.env.K_SERVICE) || process.env.LOCAL_HTTP !== 'true'
const app = createApp(await postgresAccounts(db), secure)
await app.register(fastifyStatic, { root: fileURLToPath(new URL('../web/', import.meta.url)) })
app.addHook('onClose', async () => db.end())
process.on('SIGTERM', () => void app.close())
await app.listen({ host: '0.0.0.0', port: Number(process.env.PORT || 8080) })
