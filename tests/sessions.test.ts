import assert from 'node:assert/strict'
import { test } from 'node:test'
import { once } from 'node:events'
import { normalize, sessions, sessionSeconds, type Account, type Accounts } from '../server/accounts.js'
import { createApp } from '../server/app.js'

function store(): Accounts {
  const data = new Map<string, Account>()
  return {
    async read(id) { return data.get(id) },
    async claim(candidateId, next, now) {
      const existing = [...data].find(([, account]) =>
        account.displayName.toLowerCase() === next.displayName.toLowerCase())
      const id = existing?.[0] ?? candidateId
      const current = data.get(id)
      if (current && current.expiresAt > now) return
      const displayName = current?.displayName ?? next.displayName
      data.set(id, {...next, displayName})
      return { id, displayName }
    },
    async release(id, hash) {
      const current = data.get(id)
      if (current?.sessionHash === hash)
        data.set(id, {...current, sessionHash: '', expiresAt: 0})
    }
  }
}

test('normalize variants while preserving display spelling and rejecting empty names', () => {
  assert.equal(normalize('  Priya  Kumar '), 'Priya Kumar')
  assert.equal(normalize('आरव'), 'आरव')
  for (const bad of [' ', '...', 'a'.repeat(49), '<b>']) assert.equal(normalize(bad), undefined)
})

test('an expired bearer cannot release its replacement', async () => {
  let now = 0
  const auth = sessions(store(), () => now)
  const user = normalize('Ravi')!
  const first = await auth.claim(user)
  assert.ok(first)
  const original = await auth.current(first.cookie)
  assert.ok(original)
  assert.match(original.id, /^[0-9a-f]{8}-[0-9a-f]{4}-7[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/)
  assert.equal(await auth.claim(user), undefined)
  now += sessionSeconds * 1000
  assert.equal(await auth.current(first.cookie), undefined)
  const next = await auth.claim(normalize('ravi')!)
  assert.ok(next)
  await auth.release(first.cookie)
  const renewed = await auth.current(next.cookie)
  assert.equal(renewed?.id, original.id)
  assert.equal(renewed?.displayName, original.displayName)
  assert.ok(renewed && renewed.expiresAt > original.expiresAt)
  assert.equal(await auth.current('bogus'), undefined)
})

test('API checks the request and sets a secure session cookie', async t => {
  const owners: string[] = []
  const server = createApp(store(), true, {
    list: async () => [],
    rename: async () => undefined,
    remove: async () => false,
    async create(id) {
      owners.push(id)
      return {id: 'sample', title: 'Untitled document'}
    }
  }).listen(0, '127.0.0.1')
  await once(server, 'listening')
  t.after(() => new Promise<void>(resolve => server.close(() => resolve())))
  const address = server.address()
  assert.ok(address && typeof address !== 'string')
  const base = 'http://127.0.0.1:' + address.port + '/api'
  const headers = { 'x-workspace': '1', 'content-type': 'application/json' }
  const post = (body: string) => fetch(base + '/session', { method: 'POST', headers, body })
  const join = () => post(JSON.stringify({displayName: 'Alex'}))

  assert.equal((await fetch(base + '/session', {method: 'POST'})).status, 403)
  assert.equal((await post('{')).status, 400)
  assert.equal((await post(JSON.stringify({displayName: ' '}))).status, 400)
  assert.equal((await post(JSON.stringify({displayName: 'x'.repeat(2048)}))).status, 413)
  assert.equal((await fetch(base + '/documents')).status, 401)
  const result = await join()
  assert.equal(result.status, 200)
  assert.equal(result.headers.get('cache-control'), 'no-store')
  assert.equal(result.headers.get('x-powered-by'), null)
  const setCookie = result.headers.get('set-cookie')
  assert.ok(setCookie)
  assert.match(setCookie, /Max-Age=43200/)
  assert.match(setCookie, /HttpOnly.*Secure.*SameSite=Lax/)
  assert.equal((await join()).status, 409)
  const cookie = setCookie.split(';')[0]
  assert.deepEqual(await (await fetch(base + '/documents', {headers: { cookie }})).json(), {documents: []})
  const create = (body?: string) => fetch(base + '/documents', {method:'POST', headers: {...headers, cookie}, body})
  assert.equal((await fetch(base + '/documents', {method:'POST', headers})).status, 401)
  for (const body of ['[]', 'null', '{"ownerId":"someone"}', '{"title":"Budget"}', '{"a":1}'])
    assert.equal((await create(body)).status, 400)
  assert.equal(owners.length, 0)
  assert.equal((await create()).status, 201)
  assert.equal((await create('{}')).status, 201)
  const owner = cookie.slice('workspace='.length).split('.')[0]
  assert.deepEqual(owners, [owner, owner])
  const current = async () => (await fetch(base + '/session', {headers: { cookie }})).json()
  assert.deepEqual(await current(), {displayName: 'Alex'})
  const out = await fetch(base + '/sign-out', { method: 'POST', headers: {...headers, cookie} })
  assert.match(out.headers.get('set-cookie') ?? '', /^workspace=;.*Expires=.*1970/)
  assert.deepEqual(await current(), {displayName: null})
})
