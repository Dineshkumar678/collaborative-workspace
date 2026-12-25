import type { Pool, PoolClient } from 'pg'
import { validate } from 'uuid'
import * as Y from 'yjs'
import { sessions, type Accounts } from './accounts.js'
import { effectiveRole } from './sharing.js'
import type { Request, Response, RequestHandler } from 'express'
import type { editorHub } from './editor.js'

export class DocumentError extends Error {
  constructor(readonly status:number, message:string) {super(message)}
}
export async function readDocument(db: Pick<PoolClient,'query'>, id:string) {
  const doc = new Y.Doc()
  doc.getText('body')
  const latest=await db.query('SELECT snapshot_data FROM document_versions WHERE document_id=$1 ORDER BY id DESC LIMIT 1',[id])
  if(latest.rowCount) Y.applyUpdate(doc,latest.rows[0].snapshot_data)
  const result = await db.query('SELECT update_data FROM document_updates WHERE document_id=$1 ORDER BY id',[id])
  for (const row of result.rows) Y.applyUpdate(doc,row.update_data)
  return doc
}
export interface Context {db:PoolClient,id:string,user:string,role:string,req:Request}
export type EditorHub = ReturnType<typeof editorHub>
export function documentWork(pool:Pool, accounts:Accounts, editor:EditorHub) {
  const auth=sessions(accounts)
  return function route(handler:(context:Context)=>Promise<unknown>, status=200, event?:string):RequestHandler {
    return async (req:Request,res:Response) => {
      const id=String(req.params.id)
      if (!validate(id)) return res.sendStatus(400)
      const user=await auth.current(req.cookies.workspace)
      if (!user) return res.sendStatus(401)
      try {
        const result=await editor.ordered(id,async()=>{
          const db=await pool.connect()
          try {
            await db.query('BEGIN')
            await db.query('SELECT id FROM documents WHERE id=$1 FOR UPDATE',[id])
            const role=(await db.query(effectiveRole,[id,user.id])).rows[0]?.role
            if (!role) throw new DocumentError(403,'Document access required.')
            const result=await handler({db,id,user:user.id,role,req})
            await db.query('COMMIT')
            if (event) editor.notify(id,event,event==='restored'?(result as {id:string}).id:undefined)
            return result
          } catch(e) {await db.query('ROLLBACK');throw e}
          finally {db.release()}
        })
        res.status(status).json(result)
      } catch(e) {
        if (e instanceof DocumentError) res.status(e.status).json({error:e.message})
        else throw e
      }
    }
  }
}
export function rowId(value:unknown) {
  if (typeof value !== 'string' || !/^[1-9][0-9]{0,18}$/.test(value) || BigInt(value)>9223372036854775807n)
    throw new DocumentError(400,'Invalid identifier.')
  return value
}
