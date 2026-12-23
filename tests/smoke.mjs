import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'

const base = process.env.BASE_URL || 'http://127.0.0.1:8080'
const headers = { 'content-type': 'application/json', 'x-workspace': '1' }
const name = 'Demo-' + randomUUID()
const join = displayName => fetch(base + '/api/session', { method: 'POST', headers, body: JSON.stringify({displayName}) })
async function verify(response) {
  assert.equal(response.status, 200)
  const cookie = response.headers.get('set-cookie').split(';')[0]
  try {
    const session = await fetch(base + '/api/session', { headers: { cookie } })
    assert.deepEqual(await session.json(), {displayName: name})
  } finally {
    const out = await fetch(base + '/api/sign-out', {method: 'POST', headers: { 'x-workspace':'1', cookie }})
    assert.equal(out.status, 200)
  }
  const expired = await fetch(base + '/api/session', { headers: { cookie } })
  assert.deepEqual(await expired.json(), {displayName: null})
}
assert.equal((await fetch(base + '/api/health')).status, 200)
assert.match(await (await fetch(base)).text(), /Folio/)
const results = await Promise.all([join(name), join(name)])
assert.deepEqual(results.map(r => r.status).sort(), [200,409])
await verify(results.find(r => r.ok))
await verify(await join(name.toLowerCase()))
console.log('Passed: serving UI, concurrent claim, session recovery, sign-out, account reuse')
