import {Router} from 'express'
import type {PoolClient} from 'pg'
import * as Y from 'yjs'
import {DocumentError,documentWork,readDocument,rowId,type Context} from './documentWork.js'

export async function checkpoint(db:PoolClient,id:string,label:string|null=null,user:string|null=null) {
  if (!label && !(await db.query('SELECT 1 FROM document_updates WHERE document_id=$1 LIMIT 1',[id])).rowCount) return null
  const doc=await readDocument(db,id)
  try {
    const result=await db.query('INSERT INTO document_versions(document_id,snapshot_data,label,created_by) VALUES($1,$2,$3,$4) RETURNING id',
      [id,Buffer.from(Y.encodeStateAsUpdate(doc)),label,user])
    await db.query('DELETE FROM document_updates WHERE document_id=$1',[id])
    return result.rows[0]
  } finally {doc.destroy()}
}
function writer(c:Context) {
  if (c.role!=='owner' && c.role!=='editor') throw new DocumentError(403,'Editing access required.')
}
async function source(c:Context) {
  const result=await c.db.query('SELECT id,snapshot_data FROM document_versions WHERE document_id=$1 AND id=$2',[c.id,rowId(c.req.params.version)])
  if (!result.rowCount) throw new DocumentError(404,'Version unavailable.')
  return result.rows[0]
}
export function versions(route:ReturnType<typeof documentWork>) {
  const router=Router()
  router.get('/documents/:id/preview',(_req,res,next)=>{
    res.set('Cache-Control','private, no-store')
    next()
  },route(async({db,id})=>{
    const doc=await readDocument(db,id)
    try {return {text:doc.getText('body').toString().slice(0,2400)}}
    finally {doc.destroy()}
  }))
  const path='/documents/:id/versions'
  router.get(path,route(async({db,id})=>(await db.query(`SELECT v.id,v.label,v.created_at AS at,u.display_name AS author,v.restored_from_id AS source
    FROM document_versions v LEFT JOIN users u ON u.id=v.created_by WHERE document_id=$1 ORDER BY v.id DESC`,[id])).rows))
  router.post(path,route(async c=>{
    writer(c)
    const label=c.req.body?.label
    if(typeof label!=='string' || !label.trim() || [...label.trim()].length>120 || label.includes('\0')) throw new DocumentError(400,'Enter a version name of 1 to 120 characters.')
    return checkpoint(c.db,c.id,label.trim(),c.user)
  },201,'versions'))
  router.get(path+'/:version',route(async c=>{
    const row=await source(c)
    const doc=new Y.Doc()
    try {Y.applyUpdate(doc,row.snapshot_data);return {text:doc.getText('body').toString()}}
    finally {doc.destroy()}
  }))
  router.post(path+'/:version/restore',route(async c=>{
    writer(c)
    const row=await source(c)
    await checkpoint(c.db,c.id)
    const restored=await c.db.query('INSERT INTO document_versions(document_id,snapshot_data,created_by,restored_from_id) VALUES($1,$2,$3,$4) RETURNING id',
      [c.id,row.snapshot_data,c.user,row.id])
    await c.db.query('UPDATE documents SET updated_at=now() WHERE id=$1',[c.id])
    return restored.rows[0]
  },201,'restored'))
  return router
}
