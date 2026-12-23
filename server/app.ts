import Fastify from 'fastify'
import cookie from '@fastify/cookie'
import { type Accounts, normalize, sessions, sessionSeconds } from './accounts.js'

export function createApp(accounts: Accounts, secure: boolean) {
  const app = Fastify({ bodyLimit: 2048 })
  const auth = sessions(accounts)
  const settings = { path: '/', httpOnly: true, sameSite: 'lax' as const, secure }
  app.register(cookie)
  app.addHook('onRequest', async (request, reply) => {
    reply.header('X-Content-Type-Options', 'nosniff')
    reply.header('Content-Security-Policy', "default-src 'self'; frame-ancestors 'none'; object-src 'none'; base-uri 'none'")
    if (request.url.startsWith('/api/')) reply.header('Cache-Control', 'no-store')
    if (request.method === 'POST' && request.headers['x-workspace'] !== '1')
      return reply.code(403).send({ error: 'Use the workspace to submit this request.' })
  })
  app.get('/api/health', async () => ({ ok: true }))
  app.get('/api/session', async request => {
    const user = await auth.current(request.cookies.workspace)
    return { displayName: user?.displayName ?? null }
  })
  app.post('/api/session', async (request, reply) => {
    const input = (request.body as { displayName?: unknown } | null)?.displayName
    const user = typeof input === 'string' && normalize(input)
    if (!user) return reply.code(400).send({ error: 'Enter a name of up to 48 characters using letters, numbers or common name punctuation.' })
    if (await auth.current(request.cookies.workspace))
      return reply.code(409).send({ error: 'You are already signed in. Refresh to continue.' })
    const result = await auth.claim(user)
    if (!result) return reply.code(409).send({ error: 'That name is signed in right now. Choose another name.' })
    reply.setCookie('workspace', result.cookie, { ...settings, maxAge: sessionSeconds })
    return { displayName: result.displayName }
  })
  app.post('/api/sign-out', async (request, reply) => {
    await auth.release(request.cookies.workspace)
    reply.clearCookie('workspace', settings)
    return { displayName: null }
  })
  return app
}
