import assert from 'node:assert/strict'
import { test } from 'node:test'
import { normalize, sessions, sessionSeconds, type Account, type Accounts } from '../server/accounts.js'
import { createApp } from '../server/app.js'

function store(): Accounts {
  const data = new Map<string, Account>()
  return {
    async read(id) { return data.get(id) },
    async claim(id, next, now) {
      const current = data.get(id)
      if (current && current.expiresAt > now) return
      const displayName = current?.displayName ?? next.displayName
      data.set(id, {...next, displayName})
      return displayName
    },
    async release(id, hash) {
      const current = data.get(id)
      if (current?.sessionHash === hash)
        data.set(id, {...current, sessionHash: '', expiresAt: 0})
    }
  }
}

test('normalize variants while preserving display spelling and rejecting empty names', () => {
  assert.equal(normalize('  Priya  Kumar ')!.id, normalize('priya kumar')!.id)
  assert.equal(normalize('आरव')!.name, 'आरव')
  for (const bad of [' ', '...', 'a'.repeat(49), '<b>']) assert.equal(normalize(bad), undefined)
})

test('an expired bearer cannot release its replacement', async () => {
  let now = 0
  const auth = sessions(store(), () => now)
  const user = normalize('Ravi')!
  const first = await auth.claim(user)
  assert.ok(first)
  assert.equal(await auth.claim(user), undefined)
  now += sessionSeconds * 1000
  assert.equal(await auth.current(first.cookie), undefined)
  const next = await auth.claim(normalize('ravi')!)
  assert.ok(next)
  await auth.release(first.cookie)
  assert.equal((await auth.current(next.cookie))?.displayName, 'Ravi')
  assert.equal(await auth.current('bogus'), undefined)
})

test('API checks the request and sets a secure session cookie', async t => {
  const app = createApp(store(), true)
  t.after(() => app.close())
  const request = { method: 'POST' as const, url: '/api/session', payload: {displayName: 'Alex'} }
  const headers = { 'x-workspace': '1' }
  assert.equal((await app.inject(request)).statusCode, 403)
  assert.equal((await app.inject({...request, headers, payload: {displayName: ' '}})).statusCode, 400)
  const result = await app.inject({...request, headers})
  assert.equal(result.statusCode, 200)
  assert.match(String(result.headers['set-cookie']), /HttpOnly.*Secure.*SameSite=Lax/)
  assert.equal((await app.inject({...request, headers})).statusCode, 409)
  const cookies = { workspace: result.cookies[0].value }
  const current = () => app.inject({ url: '/api/session', cookies })
  assert.equal((await current()).json().displayName, 'Alex')
  await app.inject({method: 'POST', url: '/api/sign-out', cookies, headers})
  assert.equal((await current()).json().displayName, null)
})
