import type { Pool } from 'pg'
import type { Accounts } from './accounts.js'

export function postgresAccounts(db: Pool): Accounts {
  return {
    async read(id) {
      const { rows } = await db.query(`
        SELECT display_name AS "displayName", session_hash AS "sessionHash",
               (extract(epoch FROM expires_at) * 1000)::double precision AS "expiresAt"
        FROM users WHERE id = $1 AND session_hash IS NOT NULL
      `, [id])
      return rows[0]
    },
    async claim(id, account, now) {
      // The uniqueness check and takeover of an expired session must be atomic.
      const { rows } = await db.query(`
        INSERT INTO users (id, display_name, session_hash, expires_at)
        VALUES ($1, $2, $3, $4)
        ON CONFLICT (LOWER(TRIM(display_name))) DO UPDATE
          SET session_hash = excluded.session_hash, expires_at = excluded.expires_at, updated_at = now()
          WHERE users.expires_at IS NULL OR users.expires_at <= $5
        RETURNING id, display_name AS "displayName"
      `, [id, account.displayName, account.sessionHash, new Date(account.expiresAt), new Date(now)])
      return rows[0]
    },
    async release(id, hash) {
      await db.query(`
        UPDATE users SET session_hash = NULL, expires_at = NULL, updated_at = now()
        WHERE id = $1 AND session_hash = $2
      `, [id, hash])
    }
  }
}
