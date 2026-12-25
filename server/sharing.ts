import { createHash, randomBytes } from 'node:crypto'
import { Router } from 'express'
import type { Pool } from 'pg'
import { validate, v7 } from 'uuid'
import { sessions, type Accounts } from './accounts.js'

export const effectiveRole = `SELECT CASE WHEN d.owner_id=$2 THEN 'owner' ELSE
  (SELECT max(l.role)::text FROM share_links l JOIN document_access a ON a.link_id=l.id
   WHERE l.document_id=d.id AND a.user_id=$2) END AS role FROM documents d WHERE d.id=$1`

export function sharing(db: Pool, accounts: Accounts, changed: (user: string, doc: string) => void,
  revoke: (id: string, action: () => Promise<boolean>) => Promise<boolean>) {
  const router = Router()
  const auth = sessions(accounts)
  router.use('/documents/:id/links', async (req, res, next) => {
    const user = await auth.current(req.cookies.workspace)
    if (!user) return res.sendStatus(401)
    if (!validate(req.params.id)) return res.sendStatus(400)
    const owner = await db.query('SELECT 1 FROM documents WHERE id=$1 AND owner_id=$2',[req.params.id,user.id])
    if (!owner.rowCount) return res.sendStatus(403)
    res.locals.user = user
    next()
  })
  router.get('/documents/:id/links', async (req,res) => {
    const {rows} = await db.query(`
      SELECT l.id, l.role, l.created_at,
        COALESCE(array_agg(u.display_name ORDER BY lower(u.display_name))
          FILTER (WHERE u.id IS NOT NULL), '{}') AS members
      FROM share_links l
      LEFT JOIN document_access a ON a.link_id=l.id
      LEFT JOIN users u ON u.id=a.user_id
      WHERE l.document_id=$1
      GROUP BY l.id ORDER BY l.created_at,l.id`,[req.params.id])
    res.json(rows)
  })
  router.post('/documents/:id/links', async (req,res) => {
    const role = req.body?.role
    if (!['viewer','commenter','editor'].includes(role)) return res.sendStatus(400)
    const token = randomBytes(32).toString('base64url')
    const id = v7()
    await db.query('INSERT INTO share_links(id,document_id,token_hash,role) VALUES($1,$2,$3,$4)',
      [id,req.params.id,createHash('sha256').update(token).digest(),role])
    res.status(201).json({id,role,token})
  })
  router.delete('/documents/:id/links/:link', async (req,res) => {
    const {id,link} = req.params
    if (!validate(link)) return res.sendStatus(400)
    const ok = await revoke(id, async () => {
      const result = await db.query('DELETE FROM share_links WHERE document_id=$1 AND id=$2',[id,link])
      return result.rowCount === 1
    })
    if (ok) changed(res.locals.user.id,id)
    res.sendStatus(ok ? 204 : 404)
  })
  for (const action of ['preview','join']) {
    router.post('/invitations/'+action, async (req,res) => {
      const token = req.body?.token
      if (typeof token !== 'string' || !/^[A-Za-z0-9_-]{43}$/.test(token)) return res.sendStatus(404)
      const digest = createHash('sha256').update(token).digest()
      if (action === 'preview') {
        const result = await db.query('SELECT d.title,l.role,u.display_name AS owner FROM share_links l JOIN documents d ON d.id=l.document_id JOIN users u ON u.id=d.owner_id WHERE token_hash=$1',[digest])
        return result.rowCount ? res.json(result.rows[0]) : res.sendStatus(404)
      }
      const user = await auth.current(req.cookies.workspace)
      if (!user) return res.sendStatus(401)
      const result = await db.query(`WITH grant_link AS (SELECT id, document_id FROM share_links WHERE token_hash=$1 FOR SHARE),
        joined AS (INSERT INTO document_access(user_id,link_id) SELECT $2,id FROM grant_link ON CONFLICT DO NOTHING)
        SELECT document_id AS id FROM grant_link`,[digest,user.id])
      if (!result.rowCount) return res.sendStatus(404)
      changed(user.id,result.rows[0].id)
      res.json(result.rows[0])
    })
  }
  return router
}
