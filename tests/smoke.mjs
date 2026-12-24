import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'

const base = process.env.BASE_URL || 'http://127.0.0.1:8080'
const headers = { 'content-type': 'application/json', 'x-workspace': '1' }
const name = 'Demo-' + randomUUID()
const join = displayName => fetch(base + '/api/session', { method: 'POST', headers, body: JSON.stringify({displayName}) })
async function verify(response) {
  assert.equal(response.status, 200)
  const cookie = response.headers.get('set-cookie').split(';')[0]
  const [id, token] = cookie.slice('workspace='.length).split('.')
  assert.match(id, /^[0-9a-f]{8}-[0-9a-f]{4}-7[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/)
  assert.match(token, /^[0-9a-f]{64}$/)
  try {
    const session = await fetch(base + '/api/session', { headers: { cookie } })
    assert.deepEqual(await session.json(), {displayName: name})
  } finally {
    const out = await fetch(base + '/api/sign-out', {method: 'POST', headers: { 'x-workspace':'1', cookie }})
    assert.equal(out.status, 200)
  }
  const expired = await fetch(base + '/api/session', { headers: { cookie } })
  assert.deepEqual(await expired.json(), {displayName: null})
  return id
}
assert.equal((await fetch(base + '/api/health')).status, 200)
assert.match(await (await fetch(base)).text(), /Folio/)
const legacy = 'workspace=' + 'a'.repeat(64) + '.' + 'b'.repeat(64)
const previous = await fetch(base + '/api/session', {headers: {cookie: legacy}})
assert.deepEqual(await previous.json(), {displayName: null})
const results = await Promise.all([join(name), join(name)])
assert.deepEqual(results.map(r => r.status).sort(), [200,409])
const firstId = await verify(results.find(r => r.ok))
assert.equal(await verify(await join(name.toLowerCase())), firstId)
console.log('Passed: serving UI, concurrent claim, session recovery, sign-out, legacy cookie rejection, UUID reuse')
