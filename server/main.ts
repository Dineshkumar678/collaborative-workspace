import { Pool } from 'pg'
import { sharing } from './sharing.js'
import { editorHub } from './editor.js'
import { documentWork } from './documentWork.js'
import { versions } from './versions.js'
import { discussions } from './discussions.js'
import express from 'express'
import { fileURLToPath } from 'node:url'
import { postgresDocuments } from './documents.js'
import { migrate } from './migrate.js'
import { dashboardEvents } from './dashboardEvents.js'
import { createApp } from './app.js'
import { postgresAccounts } from './postgres.js'

if (!process.env.PGHOST || !process.env.PGDATABASE || !process.env.PGUSER)
  throw new Error('Set PGHOST, PGDATABASE and PGUSER before starting the server.')

// Never serve traffic on a partially upgraded schema.
await migrate()

const db = new Pool({ max: 4, connectionTimeoutMillis: 10000 })
db.on('error', error => console.error('Idle PostgreSQL connection failed', error.message))
const secure = Boolean(process.env.K_SERVICE) || process.env.LOCAL_HTTP !== 'true'
const accounts = postgresAccounts(db)
const documents = postgresDocuments(db)
const events = dashboardEvents(accounts, documents, secure)
const editor = editorHub(db, accounts, secure, events.changed)
const links = sharing(db, accounts, events.changed, editor.revoke)
const work=documentWork(db,accounts,editor)
links.use(discussions(work),versions(work))
await editor.resumeSnapshots()
const app = createApp(accounts, secure, documents, events, links, editor)
app.use(express.static(fileURLToPath(new URL('../web/', import.meta.url))))
const server = app.listen(Number(process.env.PORT || 8080), '0.0.0.0')
events.attach(server)
editor.attach(server)
server.once('close', () => void db.end())
process.once('SIGTERM', () => {
  editor.close()
  events.close()
  server.close()
})
