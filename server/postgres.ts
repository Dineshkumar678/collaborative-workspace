import type { Pool } from 'pg'
import type { Accounts } from './accounts.js'

export async function postgresAccounts(db: Pool): Promise<Accounts> {
  await db.query(`
    CREATE TABLE IF NOT EXISTS workspace_users (
      id text PRIMARY KEY,
      display_name text NOT NULL,
      session_hash text,
      expires_at timestamptz,
      CHECK ((session_hash IS NULL) = (expires_at IS NULL))
    )
  `)
  return {
    async read(id) {
      const { rows } = await db.query(`
        SELECT display_name AS "displayName", session_hash AS "sessionHash",
               (extract(epoch FROM expires_at) * 1000)::double precision AS "expiresAt"
        FROM workspace_users WHERE id = $1 AND session_hash IS NOT NULL
      `, [id])
      return rows[0]
    },
    async claim(id, account, now) {
      // The uniqueness check and takeover of an expired session must be atomic.
      const { rows } = await db.query(`
        INSERT INTO workspace_users (id, display_name, session_hash, expires_at)
        VALUES ($1, $2, $3, $4)
        ON CONFLICT (id) DO UPDATE
          SET session_hash = excluded.session_hash, expires_at = excluded.expires_at
          WHERE workspace_users.expires_at IS NULL OR workspace_users.expires_at <= $5
        RETURNING display_name
      `, [id, account.displayName, account.sessionHash, new Date(account.expiresAt), new Date(now)])
      return rows[0]?.display_name
    },
    async release(id, hash) {
      await db.query(`
        UPDATE workspace_users SET session_hash = NULL, expires_at = NULL
        WHERE id = $1 AND session_hash = $2
      `, [id, hash])
    }
  }
}
