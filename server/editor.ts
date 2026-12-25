import type { Server } from 'node:http'
import { parseCookie } from 'cookie'
import { validate } from 'uuid'
import { WebSocket, WebSocketServer } from 'ws'
import { Pool } from 'pg'
import * as Y from 'yjs'
import { sessions, type Accounts } from './accounts.js'
import { readDocument } from './documentWork.js'
import { checkpoint } from './versions.js'
import { effectiveRole } from './sharing.js'

interface Peer {
  socket: WebSocket
  user: string
  name: string
  color: string
  client: number
  cursor: unknown
  lastPong: number
}
interface Room { doc: Y.Doc, peers: Set<Peer> }
const palette = ['#3159df','#ba3462','#177854','#8845af','#ae5914','#007988']
function participantColor(active:Peer[],userId:string) {
  const existing=active.find(peer=>peer.user===userId)
  if(existing)return existing.color
  const used=new Set(active.map(peer=>peer.color))
  for(const color of palette)if(!used.has(color))return color
  // Use six-digit RGB so the cursor renderer can append its alpha channel.
  for(let i=1;;i++){
    const rgb=(Math.imul(i,0x9e3779)>>>0)&0xffffff
    const color='#'+rgb.toString(16).padStart(6,'0')
    if(!used.has(color) && Math.max(rgb>>16,(rgb>>8)&255,rgb&255)<180)return color
  }
}
const encode = (data: Uint8Array) => Buffer.from(data).toString('base64')
const send = (ws: WebSocket, value: object) => {
  if (ws.readyState === WebSocket.OPEN) ws.send(JSON.stringify(value))
}

export function editorHub(db: Pool, accounts: Accounts, secure: boolean, changed: (user: string, id: string) => void) {
  const auth = sessions(accounts)
  const sockets = new WebSocketServer({noServer:true, maxPayload: 4 * 1024 * 1024})
  const rooms = new Map<string,Room>()
  const tails = new Map<string,Promise<unknown>>()
  function ordered<T>(id: string, work: () => Promise<T>) {
    const task = (tails.get(id) ?? Promise.resolve()).then(work)
    const tail = task.catch(() => {})
    tails.set(id,tail)
    void tail.then(() => { if (tails.get(id) === tail) tails.delete(id) })
    return task
  }
  async function role(id: string, user: string) {
    return (await db.query(effectiveRole,[id,user])).rows[0]?.role as string | undefined
  }
  function online(id: string) {
    const users = new Map<string,{id:string,displayName:string,color:string}>()
    for (const p of rooms.get(id)?.peers ?? []) users.set(p.user,{id:p.user,displayName:p.name,color:p.color})
    return [...users.values()]
  }
  function presence(room: Room) {
    const peers = [...room.peers].map(p => ({client:p.client,name:p.name,color:p.color,cursor:p.cursor}))
    for (const p of room.peers) send(p.socket,{type:'presence',peers})
  }
  function detach(id: string, p: Peer) {
    const room = rooms.get(id)
    if (!room?.peers.delete(p)) return
    presence(room)
    changed(p.user,id)
    if (!room.peers.size) { room.doc.destroy(); rooms.delete(id) }
  }
  async function revoke(id: string, action: () => Promise<boolean>) {
    return ordered(id,async () => {
      if (!await action()) return false
      for (const p of [...rooms.get(id)?.peers ?? []]) {
        const access = await role(id,p.user)
        if (access) send(p.socket,{type:'role',role:access})
        else { detach(id,p); p.socket.close(4003,'Access removed') }
      }
      return true
    })
  }
  function attach(server: Server) {
    server.on('upgrade',(req,stream,head) => {
      if (req.url === '/api/dashboard') return
      const id = req.url?.match(/^\/api\/editor\/([\w-]+)$/)?.[1]
      if (!id || !validate(id) || req.headers.origin !== (secure?'https://':'http://')+req.headers.host) return stream.destroy()
      const cookie = parseCookie(req.headers.cookie ?? '').workspace
      sockets.handleUpgrade(req,stream,head,ws => {
        let peer: Peer | undefined
        let expiry = setTimeout(() => ws.close(4001),10000)
        ws.on('error',() => ws.terminate())
        ws.on('close',() => {
          clearTimeout(expiry)
          if (peer) void ordered(id,async () => detach(id,peer!))
        })
        ws.on('pong',() => { if (peer) peer.lastPong = Date.now() })
        ws.on('message',raw => {
          void ordered(id,async () => {
            if (ws.readyState !== WebSocket.OPEN) return
            const m = JSON.parse(raw.toString())
            if (!peer) {
              if (m.type !== 'hello' || !Number.isInteger(m.client) || m.client < 0 || m.client > 0xffffffff) return ws.close(1008)
              const user = await auth.current(cookie)
              if (!user || (m.account!==undefined && m.account!==user.displayName)) return ws.close(4001)
              const access = await role(id,user.id)
              if (!access) return ws.close(4003)
              const marker=(await db.query('SELECT id FROM document_versions WHERE document_id=$1 AND restored_from_id IS NOT NULL ORDER BY id DESC LIMIT 1',[id])).rows[0]?.id ?? null
              if(m.marker!==marker && (m.marker!==undefined || marker!==null)) {
                send(ws,{type:'reset',marker});return ws.close(4010,'Reload restored document')
              }
              let room = rooms.get(id)
              if (!room) {
                const doc = await readDocument(db,id)
                room = {doc,peers:new Set()}
              }
              const update = encode(Y.encodeStateAsUpdate(room.doc,Buffer.from(m.vector,'base64')))
              if (ws.readyState !== WebSocket.OPEN) return
              rooms.set(id,room)
              const active = [...room.peers]
              if (active.some(p => p.client === m.client)) return ws.close(1008)
              const color = participantColor(active,user.id)
              peer = {socket:ws,user:user.id,name:user.displayName,color,client:m.client,cursor:null,lastPong:Date.now()}
              room.peers.add(peer)
              clearTimeout(expiry)
              expiry = setTimeout(() => ws.close(4001),Math.max(0,user.expiresAt-Date.now()))
              send(ws,{type:'sync',update,vector:encode(Y.encodeStateVector(room.doc)),role:access})
              presence(room)
              changed(user.id,id)
              return
            }
            const room = rooms.get(id)
            if (!room?.peers.has(peer)) return ws.close(4003)
            if (m.type === 'cursor') {
              if (JSON.stringify(m.cursor ?? null).length > 1024) return ws.close(1008)
              peer.cursor = m.cursor
              presence(room)
              return
            }
            if (m.type !== 'update' || !(await auth.current(cookie))) return ws.close(4001)
            const access = await role(id,peer.user)
            if (access !== 'owner' && access !== 'editor') return send(ws,{type:'denied',status:403,role:access})
            const bytes = Buffer.from(m.update,'base64')
            Y.decodeUpdate(bytes)
            const saved = await db.query(`WITH touched AS (UPDATE documents SET updated_at=now() WHERE id=$1 RETURNING id)
              INSERT INTO document_updates(document_id,update_data) SELECT id,$2 FROM touched`,[id,bytes])
            if (!saved.rowCount) return ws.close(4003)
            scheduleSnapshot(id)
            Y.applyUpdate(room.doc,bytes)
            for (const other of room.peers) if (other !== peer) send(other.socket,{type:'update',update:m.update})
            send(ws,{type:'ack',seq:m.seq})
          }).catch(() => ws.close(1011,'Unable to process editor message'))
        })
      })
    })
    const heartbeat = setInterval(() => {
      for (const room of rooms.values()) for (const p of room.peers) {
        if (Date.now()-p.lastPong>=1400) p.socket.terminate()
        else p.socket.ping()
      }
    },500)
    server.once('close',() => clearInterval(heartbeat))
  }
  function disconnect(user: string) {
    for (const room of rooms.values()) for (const p of room.peers) if (p.user === user) p.socket.close(4001)
  }
  function deleted(id: string) {
    for (const p of rooms.get(id)?.peers ?? []) p.socket.close(4003,'Document deleted')
  }
  const timers=new Map<string,NodeJS.Timeout>()
  const counts=new Map<string,number>()
  function scheduleSnapshot(id:string, initialCount?:number) {
    clearTimeout(timers.get(id))
    const count=initialCount ?? (counts.get(id) ?? 0)+1
    counts.set(id,count)
    const save=()=>{void ordered(id,async()=>{
      if(timers.get(id)!==timer)return
      timers.delete(id)
      const client=await db.connect()
      try {
        await client.query('BEGIN')
        await client.query('SELECT id FROM documents WHERE id=$1 FOR UPDATE',[id])
        const version=await checkpoint(client,id)
        await client.query('COMMIT')
        counts.delete(id)
        if(version) notify(id,'versions')
      } catch(e){await client.query('ROLLBACK');throw e}
      finally {client.release()}
    }).catch(()=>{console.error('Automatic version save failed');scheduleSnapshot(id,0)})}
    const timer=setTimeout(save,count>=1000?0:30000)
    timers.set(id,timer)
  }
  async function resumeSnapshots(){
    const pending=await db.query('SELECT document_id,count(*) AS n FROM document_updates GROUP BY document_id')
    for(const r of pending.rows) scheduleSnapshot(r.document_id,Number(r.n))
  }
  function close() { for(const timer of timers.values()) clearTimeout(timer); for (const ws of sockets.clients) ws.terminate(); sockets.close() }
  function notify(id:string,type:string,marker?:string) {
    const room=rooms.get(id)
    if(type==='restored' || type==='versions'){
      clearTimeout(timers.get(id));timers.delete(id);counts.delete(id)
    }
    if(type==='restored' && room) {
      for(const p of room.peers){send(p.socket,{type,marker});p.socket.close(4010,'Document restored');changed(p.user,id)}
      rooms.delete(id);room.doc.destroy()
    } else for (const p of room?.peers ?? []) send(p.socket,{type})
  }
  return {resumeSnapshots,notify,ordered,attach,revoke,disconnect,deleted,online,close}
}
