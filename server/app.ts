import express, { type ErrorRequestHandler } from 'express'
import type { dashboardEvents } from './dashboardEvents.js'
import type { Documents } from './documents.js'
import { validate as isUuid } from 'uuid'
import cookieParser from 'cookie-parser'
import { type Accounts, normalize, sessions, sessionSeconds } from './accounts.js'

const handleApiError: ErrorRequestHandler = (error, _req, res, next) => {
  if (res.headersSent) return next(error)
  if (error.status === 413) return res.status(413).json({ error: 'Request too large.' })
  if (error.status === 415) return res.status(415).json({ error: 'Unsupported request encoding.' })
  if (error.status === 400) return res.status(400).json({ error: 'Invalid request.' })
  console.error('API request failed', error.code ?? error.name)
  res.status(500).json({ error: 'Unable to complete the request.' })
}

interface EditorHooks {
  online(id:string): import('./documents.js').DocumentSummary['onlineUsers']
  deleted(id:string):void
  disconnect(user:string):void
}

export function createApp(accounts: Accounts, secure: boolean, documents: Documents, events?: ReturnType<typeof dashboardEvents>, links?: express.Router, editor?: EditorHooks) {
  const app = express()
  const auth = sessions(accounts)
  const settings = { path: '/', httpOnly: true, sameSite: 'lax' as const, secure }
  app.disable('x-powered-by')
  app.disable('etag')
  app.use((req, res, next) => {
    res.set('X-Content-Type-Options', 'nosniff')
    res.set('Content-Security-Policy', "default-src 'self'; style-src 'self' 'unsafe-inline'; frame-ancestors 'none'; object-src 'none'; base-uri 'none'")
    next()
  })
  app.use('/api', (req, res, next) => {
    res.set('Cache-Control', 'no-store')
    if (!['GET', 'HEAD', 'OPTIONS'].includes(req.method) && req.get('X-Workspace') !== '1') {
      return res.status(403).json({ error: 'Use the workspace to submit this request.' })
    }
    next()
  }, cookieParser(), (req,res,next) => {
    const discussion = /^\/documents\/[^/]+\/threads(?:\/|$)/.test(req.path)
    return express.json({ limit: discussion ? '64kb' : 2048 })(req,res,next)
  })

  if (links) app.use('/api',links)
  app.get('/api/documents', async (req, res) => {
    const user = await auth.current(req.cookies.workspace)
    if (!user) return res.status(401).json({ error: 'Sign in to see your documents.' })
    const rows = await documents.list(user.id)
    res.json({ documents: rows.map(d => ({...d,onlineUsers:editor?.online(d.id) ?? []})) })
  })
  app.post('/api/documents', async (req, res) => {
    const user = await auth.current(req.cookies.workspace)
    if (!user) return res.status(401).json({ error: 'Sign in to create a document.' })
    const hasBody = req.get('transfer-encoding') || Number(req.get('content-length')) > 0
    if (hasBody && !req.is('application/json'))
      return res.status(415).json({ error: 'Use an empty request or JSON.' })
    if (req.body !== undefined && (Array.isArray(req.body) || Object.keys(req.body).length > 0))
      return res.status(400).json({ error: 'Create a document with an empty body or {}.' })
    const created = await documents.create(user.id)
    events?.changed(user.id, created.id)
    res.status(201).json(created)
  })
  app.patch('/api/documents/:id', async (req, res) => {
    const user = await auth.current(req.cookies.workspace)
    if (!user) return res.status(401).json({ error: 'Sign in to rename a document.' })
    const { id } = req.params
    if (!isUuid(id)) return res.status(400).json({ error: 'Invalid document ID.' })
    const title = typeof req.body?.title === 'string' ? req.body.title.trim() : ''
    if (!title || [...title].length > 255 || title.includes('\0') || Object.keys(req.body).length !== 1)
      return res.status(400).json({ error: 'Provide only a title of 1 to 255 characters.' })
    const saved = await documents.rename(id, user.id, title)
    if (!saved) return res.status(403).json({ error: 'Only the owner can rename this document.' })
    events?.changed(user.id, id)
    res.json(saved)
  })
  app.delete('/api/documents/:id', async (req, res) => {
    const user = await auth.current(req.cookies.workspace)
    if (!user) return res.status(401).json({ error: 'Sign in to delete a document.' })
    const { id } = req.params
    if (!isUuid(id)) return res.status(400).json({ error: 'Invalid document ID.' })
    if (!await documents.remove(id, user.id))
      return res.status(403).json({ error: 'Only the owner can delete this document.' })
    editor?.deleted(id)
    events?.changed(user.id, id, true)
    res.status(204).end()
  })
  app.get('/api/health', (_req, res) => res.json({ ok: true }))
  app.get('/api/session', async (req, res) => {
    const user = await auth.current(req.cookies.workspace)
    if(user)res.set('X-Session-Expires',String(user.expiresAt))
    res.json({ displayName: user?.displayName ?? null })
  })
  app.post('/api/session', async (req, res) => {
    const input: unknown = req.body?.displayName
    const name = typeof input === 'string' && normalize(input)
    if (!name) return res.status(400).json({ error: 'Enter a name of up to 48 characters using letters, numbers or common name punctuation.' })
    if (await auth.current(req.cookies.workspace))
      return res.status(409).json({ error: 'You are already signed in. Refresh to continue.' })
    const result = await auth.claim(name)
    if (!result) return res.status(409).json({ error: 'That name is signed in right now. Choose another name.' })
    res.cookie('workspace', result.cookie, { ...settings, maxAge: sessionSeconds * 1000 })
    res.set('X-Session-Expires',String(Date.now()+sessionSeconds*1000))
    res.json({ displayName: result.displayName })
  })
  app.post('/api/sign-out', async (req, res) => {
    const user = await auth.current(req.cookies.workspace)
    await auth.release(req.cookies.workspace)
    if (user) { events?.disconnect(user.id); editor?.disconnect(user.id) }
    res.clearCookie('workspace', settings)
    res.json({ displayName: null })
  })
  app.use('/api', handleApiError)
  return app
}
