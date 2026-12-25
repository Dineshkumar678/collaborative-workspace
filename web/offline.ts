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
// Keep the original store name so previously saved offline text remains available.
// Only the active replica can sync. Blocked batches are read only for export or discard.
export interface BlockedChanges {
  key:string
  name:string
  id:string
  text:string
  title?:string
  reason?:'restore'|'permission'|'unavailable'
  pending?:string[]
  blockedAt?:number
}
const blockedStore='drafts'
const updates=typeof BroadcastChannel==='function'?new BroadcastChannel('folio-blocked'):undefined
function notifyBlocked(){
  window.dispatchEvent(new Event('folio-blocked'))
  updates?.postMessage(null)
}
export function watchBlocked(refresh:()=>void){
  window.addEventListener('folio-blocked',refresh)
  updates?.addEventListener('message',refresh)
  return ()=>{
    window.removeEventListener('folio-blocked',refresh)
    updates?.removeEventListener('message',refresh)
  }
}
let connection:Promise<IDBDatabase> | undefined
function database() {
  if(!connection) connection=new Promise<IDBDatabase>((resolve,reject)=>{
    const request=indexedDB.open('folio-offline',1)
    request.onupgradeneeded=()=>{
      const db=request.result
      db.createObjectStore('replicas',{keyPath:['name','id']})
      db.createObjectStore(blockedStore,{keyPath:'key'}).createIndex('name','name')
    }
    request.onsuccess=()=>resolve(request.result)
    request.onerror=()=>{connection=undefined;reject(request.error)}
  })
  return connection
}

// All changes to one replica are read/modify/write operations in a single IndexedDB
// transaction. Another tab can acknowledge only the update IDs it actually sent.
async function change<T>(name:string,id:string,fn:(row:Replica|undefined,replicas:IDBObjectStore,blocked:IDBObjectStore)=>T) {
  const db=await database()
  return new Promise<T>((resolve,reject)=>{
    const tx=db.transaction(['replicas',blockedStore],'readwrite')
    const replicas=tx.objectStore('replicas')
    const get=replicas.get([name,id])
    let result:T
    get.onsuccess=()=>{
      try{result=fn(get.result,replicas,tx.objectStore(blockedStore))}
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
export function blockPending(name:string,id:string,marker:Marker|undefined,next?:Marker,title?:string) {
  return change(name,id,(row,store,blocked)=>{
    if(!row || (marker!==undefined && row.marker!==marker)) return
    if(row.pending.length){
      const doc=new Y.Doc()
      try{
        Y.applyUpdate(doc,row.state)
        blocked.put({
          key:crypto.randomUUID(),name,id,title,blockedAt:Date.now(),pending:row.pending,
          reason:next===undefined?'unavailable':next!==row.marker?'restore':'permission',
          text:doc.getText('body').toString()
        } satisfies BlockedChanges)
      }finally{doc.destroy()}
    }
    if(next===undefined)store.delete([name,id])
    else store.put({name,id,marker:next,state:new Uint8Array([0,0]),pending:[],role:''})
    return row.pending.length>0
  }).then(changed=>{if(changed)notifyBlocked()})
}
export async function discardBlocked(item:BlockedChanges){
  await change(item.name,item.id,(_row,_store,blocked)=>{blocked.delete(item.key)})
  notifyBlocked()
}

export async function blockedFor(name:string):Promise<BlockedChanges[]>{
  // Import text saved by older tabs before removing their temporary copy.
  const prefix='folio-draft:'+name+':'
  for(const key of Object.keys(sessionStorage).filter(k=>k.startsWith(prefix))){
    const id=key.slice(prefix.length)
    const text=sessionStorage.getItem(key)
    if(text===null)continue
    await change(name,id,(_row,_store,blocked)=>{blocked.put({key,name,id,text})})
    sessionStorage.removeItem(key)
  }
  const db=await database()
  return new Promise((resolve,reject)=>{
    const req=db.transaction(blockedStore).objectStore(blockedStore).index('name').getAll(name)
    req.onsuccess=()=>resolve(req.result.sort((a:BlockedChanges,b:BlockedChanges)=>(b.blockedAt??0)-(a.blockedAt??0)))
    req.onerror=()=>reject(req.error)
  })
}
export function cachedList(name:string):DocumentSummary[]|undefined {
  try{return JSON.parse(localStorage.getItem('folio-list:'+name) ?? 'null') ?? undefined}catch{return undefined}
}
export async function reconcile(name:string,rows:DocumentSummary[],previous:DocumentSummary[]=[]) {
  const db=await database()
  const keys=await new Promise<IDBValidKey[]>((resolve,reject)=>{
    const request=db.transaction('replicas').objectStore('replicas').getAllKeys(IDBKeyRange.bound([name],[name,[]]))
    request.onsuccess=()=>resolve(request.result);request.onerror=()=>reject(request.error)
  })
  for(const key of keys){
    const id=(key as string[])[1]
    const current=rows.find(d=>d.id===id)
    if(!current) await blockPending(name,id,undefined,undefined,previous.find(d=>d.id===id)?.title)
    else if(current.role==='viewer'||current.role==='commenter'){
      const row=await readReplica(name,id)
      if(row?.pending.length) await blockPending(name,id,row.marker,row.marker,current.title)
      else await change(name,id,(r,store)=>{if(r)store.put({...r,role:current.role})})
    }
  }
}
