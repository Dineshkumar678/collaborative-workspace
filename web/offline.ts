import * as Y from 'yjs'
import type { DocumentSummary } from '../server/documents'

type Marker = string | null
export interface Replica {
  name:string
  id:string
  marker:Marker
  state:Uint8Array
  pending:string[]
  role:string
}
interface Draft { key:string,name:string,id:string,text:string }
let connection:Promise<IDBDatabase> | undefined
function database() {
  if(!connection) connection=new Promise<IDBDatabase>((resolve,reject)=>{
    const request=indexedDB.open('folio-offline',1)
    request.onupgradeneeded=()=>{
      const db=request.result
      db.createObjectStore('replicas',{keyPath:['name','id']})
      db.createObjectStore('drafts',{keyPath:'key'}).createIndex('name','name')
    }
    request.onsuccess=()=>resolve(request.result)
    request.onerror=()=>{connection=undefined;reject(request.error)}
  })
  return connection
}

// All changes to one replica are read/modify/write operations in a single IndexedDB
// transaction. Another tab can acknowledge only the update IDs it actually sent.
async function change<T>(name:string,id:string,fn:(row:Replica|undefined,replicas:IDBObjectStore,drafts:IDBObjectStore)=>T) {
  const db=await database()
  return new Promise<T>((resolve,reject)=>{
    const tx=db.transaction(['replicas','drafts'],'readwrite')
    const replicas=tx.objectStore('replicas')
    const get=replicas.get([name,id])
    let result:T
    get.onsuccess=()=>{
      try{result=fn(get.result,replicas,tx.objectStore('drafts'))}
      catch(error){tx.abort();reject(error)}
    }
    tx.oncomplete=()=>resolve(result)
    tx.onabort=()=>reject(tx.error ?? Error('Local storage transaction failed'))
  })
}
export const readReplica=(name:string,id:string)=>change(name,id,row=>row)
export function record(name:string,id:string,marker:Marker,role:string,update:Uint8Array,token?:string) {
  return change(name,id,(row,store)=>{
    if(row && row.marker!==marker) throw Error('Document version changed')
    const state=row ? Y.mergeUpdates([row.state,update]) : update
    const pending=row?.pending ?? []
    if(token) pending.push(token)
    store.put({name,id,marker,state,pending,role})
  })
}
export function acknowledge(name:string,id:string,marker:Marker,ids:Set<string>) {
  return change(name,id,(row,store)=>{
    if(row && row.marker===marker) store.put({...row,pending:row.pending.filter(token=>!ids.has(token))})
  })
}
export function isolate(name:string,id:string,marker:Marker|undefined,next?:Marker) {
  return change(name,id,(row,store,drafts)=>{
    if(!row || (marker!==undefined && row.marker!==marker)) return
    if(row.pending.length){
      const doc=new Y.Doc()
      try{
        Y.applyUpdate(doc,row.state)
        drafts.put({key:crypto.randomUUID(),name,id,text:doc.getText('body').toString()})
      }finally{doc.destroy()}
    }
    if(next===undefined)store.delete([name,id])
    else store.put({name,id,marker:next,state:new Uint8Array([0,0]),pending:[],role:''})
  }).then(()=>window.dispatchEvent(new Event('folio-drafts')))
}
export async function draftsFor(name:string):Promise<Draft[]>{
  const db=await database()
  return new Promise((resolve,reject)=>{
    const req=db.transaction('drafts').objectStore('drafts').index('name').getAll(name)
    req.onsuccess=()=>resolve(req.result)
    req.onerror=()=>reject(req.error)
  })
}
export function cachedList(name:string):DocumentSummary[]|undefined {
  try{return JSON.parse(localStorage.getItem('folio-list:'+name) ?? 'null') ?? undefined}catch{return undefined}
}
export async function reconcile(name:string,rows:DocumentSummary[]) {
  const db=await database()
  const keys=await new Promise<IDBValidKey[]>((resolve,reject)=>{
    const request=db.transaction('replicas').objectStore('replicas').getAllKeys(IDBKeyRange.bound([name],[name,[]]))
    request.onsuccess=()=>resolve(request.result);request.onerror=()=>reject(request.error)
  })
  for(const key of keys){
    const id=(key as string[])[1]
    const current=rows.find(d=>d.id===id)
    if(!current) await isolate(name,id,undefined)
    else if(current.role==='viewer'||current.role==='commenter'){
      const row=await readReplica(name,id)
      if(row?.pending.length) await isolate(name,id,row.marker)
      else await change(name,id,(r,store)=>{if(r)store.put({...r,role:current.role})})
    }
  }
}
