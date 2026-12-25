import { Router } from 'express'
import * as Y from 'yjs'
import { documentWork, DocumentError, readDocument, rowId, type Context } from './documentWork.js'

function message(c:Context) {
  if (c.role==='viewer') throw new DocumentError(403,'Comment access required.')
  const body=c.req.body?.body
  if (typeof body !== 'string' || !body.trim() || [...body.trim()].length>2000 || body.includes('\0'))
    throw new DocumentError(400,'Enter a comment of 1 to 2,000 characters.')
  return body.trim()
}
function anchor(input:unknown, doc:Y.Doc) {
  try {
    if (typeof input!=='string' || input.length>512) throw Error()
    const bytes=Buffer.from(input,'base64')
    const pos=Y.createAbsolutePositionFromRelativePosition(Y.decodeRelativePosition(bytes),doc)
    if (!pos || pos.type!==doc.getText('body')) throw Error()
    return {bytes,index:pos.index}
  } catch {throw new DocumentError(409,'Select a current passage and try again.')}
}
export function discussions(route:ReturnType<typeof documentWork>) {
  const router=Router()
  const path='/documents/:id/threads'
  router.get(path,route(async({db,id,user})=>{
    const {rows}=await db.query(`SELECT t.id, encode(t.start_anchor,'base64') AS start, encode(t.end_anchor,'base64') AS end,
      t.original_text AS quote,t.is_resolved AS resolved,
      (array_agg(c.author_id ORDER BY c.id))[1]=$2 AS mine,
      json_agg(json_build_object('id',c.id::text,'body',c.body,'author',u.display_name,'at',c.created_at) ORDER BY c.id) AS messages
      FROM comment_threads t JOIN comments c ON c.thread_id=t.id JOIN users u ON u.id=c.author_id
      WHERE t.document_id=$1 GROUP BY t.id ORDER BY t.id`,[id,user])
    return rows
  }))
  router.post(path,route(async c=>{
    const body=message(c)
    const doc=await readDocument(c.db,c.id)
    try {
      const start=anchor(c.req.body.start,doc), end=anchor(c.req.body.end,doc)
      const quote=doc.getText('body').toString().slice(start.index,end.index)
      if (!quote || quote!==c.req.body.quote) throw new DocumentError(409,'The selection changed. Select it again.')
      const result=await c.db.query('INSERT INTO comment_threads(document_id,start_anchor,end_anchor,original_text) VALUES($1,$2,$3,$4) RETURNING id',
        [c.id,start.bytes,end.bytes,quote])
      const thread=result.rows[0].id
      await c.db.query('INSERT INTO comments(thread_id,author_id,body) VALUES($1,$2,$3)',[thread,c.user,body])
      return {id:thread}
    } finally {doc.destroy()}
  },201,'discussions'))
  router.post(path+'/:thread/replies',route(async c=>{
    const body=message(c)
    const result=await c.db.query(`INSERT INTO comments(thread_id,author_id,body)
      SELECT id,$3,$4 FROM comment_threads WHERE id=$1 AND document_id=$2 AND NOT is_resolved RETURNING id`,
      [rowId(c.req.params.thread),c.id,c.user,body])
    if (!result.rowCount) throw new DocumentError(409,'This discussion is closed or unavailable.')
    return result.rows[0]
  },201,'discussions'))
  router.post(path+'/:thread/resolve',route(async c=>{
    const result=await c.db.query(`UPDATE comment_threads t SET is_resolved=true WHERE id=$1 AND document_id=$2
      AND ($3 IN ('owner','editor') OR ($3='commenter' AND $4=(SELECT author_id FROM comments WHERE thread_id=t.id ORDER BY id LIMIT 1))) RETURNING id`,
      [rowId(c.req.params.thread),c.id,c.role,c.user])
    if (!result.rowCount) throw new DocumentError(403,'You cannot resolve this discussion.')
    return result.rows[0]
  },200,'discussions'))
  return router
}
