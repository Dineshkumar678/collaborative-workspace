import { createHash, randomBytes } from 'node:crypto'


export const sessionSeconds = 60 * 60 * 12
const digest = (value: string) => createHash('sha256').update(value).digest('hex')
export type Account = { displayName: string, sessionHash: string, expiresAt: number }
export interface Accounts {
  read(id: string): Promise<Account | undefined>
  claim(id: string, account: Account, now: number): Promise<string | undefined>
  release(id: string, sessionHash: string): Promise<void>
}

export function normalize(input: string) {
  const name = input.normalize('NFKC').trim().replace(/ +/g, ' ')
  if (!/^[\p{L}\p{M}\p{N} .'’_-]+$/u.test(name) || !/[\p{L}\p{N}]/u.test(name) || [...name].length > 48) return
  return { id: digest(name.toLowerCase()), name }
}

function parse(cookie?: string) {
  if (!cookie || !/^[a-f0-9]{64}\.[a-f0-9]{64}$/.test(cookie)) return
  const [id, token] = cookie.split('.')
  return { id, hash: digest(token) }
}

export function sessions(accounts: Accounts, now = Date.now) {
  return {
    async claim(user: {id: string, name: string}) {
      const token = randomBytes(32).toString('hex')
      const time = now()
      const displayName = await accounts.claim(user.id, {
        displayName: user.name, sessionHash: digest(token), expiresAt: time + sessionSeconds * 1000
      }, time)
      if (displayName) return { displayName, cookie: user.id + '.' + token }
    },
    async current(cookie?: string) {
      const key = parse(cookie)
      if (!key) return
      const account = await accounts.read(key.id)
      if (account && account.sessionHash === key.hash && account.expiresAt > now())
        return { displayName: account.displayName, id: key.id }
    },
    async release(cookie?: string) {
      const key = parse(cookie)
      if (!key) return
      await accounts.release(key.id, key.hash)
    }
  }
}
