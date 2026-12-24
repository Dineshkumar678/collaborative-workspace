import { v7 as uuidv7 } from 'uuid'
import type { Pool } from 'pg'

export interface DocumentSummary {
  id: string
  title: string
  owner: { id: string, displayName: string }
  role: 'owner' | 'editor' | 'commenter' | 'viewer'
  updatedAt: string
  onlineUsers: { id: string, displayName: string, color: string }[]
}

export type DocumentIdentity = Pick<DocumentSummary, 'id' | 'title'>
export interface Documents {
  rename(id: string, ownerId: string, title: string): Promise<DocumentIdentity | undefined>
  remove(id: string, ownerId: string): Promise<boolean>
  list(userId: string): Promise<DocumentSummary[]>
  create(ownerId: string): Promise<DocumentIdentity>
}

export function postgresDocuments(db: Pick<Pool, 'query'>): Documents {
  async function list(userId: string) {
    const result = await db.query<Omit<DocumentSummary, 'onlineUsers' | 'updatedAt'> & { updatedAt: Date }>(`
      WITH joined AS (
        SELECT l.document_id, MAX(l.role) AS role
        FROM document_access a JOIN share_links l ON l.id = a.link_id
        WHERE a.user_id = $1 GROUP BY l.document_id
      )
      SELECT d.id, d.title, d.updated_at AS "updatedAt",
             json_build_object('id', u.id, 'displayName', u.display_name) AS owner,
             CASE WHEN d.owner_id = $1 THEN 'owner' ELSE j.role::text END AS role
      FROM documents d JOIN users u ON u.id = d.owner_id
      LEFT JOIN joined j ON j.document_id = d.id
      WHERE d.owner_id = $1 OR j.document_id IS NOT NULL
      ORDER BY d.updated_at DESC, d.id DESC
    `, [userId])
    return result.rows.map(row => ({ ...row, updatedAt: row.updatedAt.toISOString(), onlineUsers: [] }))
  }

  async function create(ownerId: string) {
    // One statement commits the private metadata before the API returns.
    const { rows } = await db.query<DocumentIdentity>(
      'INSERT INTO documents (id, owner_id) VALUES ($1, $2) RETURNING id, title',
      [uuidv7(), ownerId]
    )
    return rows[0]
  }

  async function rename(id: string, ownerId: string, title: string) {
    const { rows } = await db.query<DocumentIdentity>(
      'UPDATE documents SET title = $3, updated_at = now() WHERE id = $1 AND owner_id = $2 RETURNING id, title',
      [id, ownerId, title]
    )
    return rows[0]
  }

  async function remove(id: string, ownerId: string) {
    const result = await db.query('DELETE FROM documents WHERE id = $1 AND owner_id = $2', [id, ownerId])
    return result.rowCount === 1
  }

  return { list, create, rename, remove }
}
