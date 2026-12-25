import type { Server } from 'node:http'
import { parseCookie } from 'cookie'
import { validate } from 'uuid'
import { WebSocket, WebSocketServer } from 'ws'
import { Pool } from 'pg'
import * as Y from 'yjs'
import { sessions, type Accounts } from './accounts.js'
import { effectiveRole } from './sharing.js'

interface Peer {
  socket: WebSocket
  user: string
  name: string
  color: string
  client: number
  cursor: unknown
  alive: boolean
}
interface Room { doc: Y.Doc, peers: Set<Peer> }
const palette = ['#3159df','#ba3462','#177854','#8845af','#ae5914','#007988']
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
        ws.on('pong',() => { if (peer) peer.alive = true })
        ws.on('message',raw => {
          void ordered(id,async () => {
            if (ws.readyState !== WebSocket.OPEN) return
            const m = JSON.parse(raw.toString())
            if (!peer) {
              if (m.type !== 'hello' || !Number.isInteger(m.client) || m.client < 0 || m.client > 0xffffffff) return ws.close(1008)
              const user = await auth.current(cookie)
              if (!user) return ws.close(4001)
              const access = await role(id,user.id)
              if (!access) return ws.close(4003)
              let room = rooms.get(id)
              if (!room) {
                const doc = new Y.Doc()
                const {rows} = await db.query('SELECT update_data FROM document_updates WHERE document_id=$1 ORDER BY id',[id])
                for (const row of rows) Y.applyUpdate(doc,row.update_data)
                room = {doc,peers:new Set()}
              }
              const update = encode(Y.encodeStateAsUpdate(room.doc,Buffer.from(m.vector,'base64')))
              if (ws.readyState !== WebSocket.OPEN) return
              rooms.set(id,room)
              const active = [...room.peers]
              if (active.some(p => p.client === m.client)) return ws.close(1008)
              const color = active.find(p => p.user === user.id)?.color ?? palette.find(c => !active.some(p => p.color === c)) ?? palette[active.length % palette.length]
              peer = {socket:ws,user:user.id,name:user.displayName,color,client:m.client,cursor:null,alive:true}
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
            if (access !== 'owner' && access !== 'editor') return send(ws,{type:'denied',role:access})
            const bytes = Buffer.from(m.update,'base64')
            Y.decodeUpdate(bytes)
            const saved = await db.query(`WITH touched AS (UPDATE documents SET updated_at=now() WHERE id=$1 RETURNING id)
              INSERT INTO document_updates(document_id,update_data) SELECT id,$2 FROM touched`,[id,bytes])
            if (!saved.rowCount) return ws.close(4003)
            Y.applyUpdate(room.doc,bytes)
            for (const other of room.peers) if (other !== peer) send(other.socket,{type:'update',update:m.update})
            send(ws,{type:'ack',seq:m.seq})
          }).catch(() => ws.close(1011,'Unable to process editor message'))
        })
      })
    })
    const heartbeat = setInterval(() => {
      for (const room of rooms.values()) for (const p of room.peers) {
        if (!p.alive) p.socket.terminate()
        else { p.alive = false; p.socket.ping() }
      }
    },30000)
    server.once('close',() => clearInterval(heartbeat))
  }
  function disconnect(user: string) {
    for (const room of rooms.values()) for (const p of room.peers) if (p.user === user) p.socket.close(4001)
  }
  function deleted(id: string) {
    for (const p of rooms.get(id)?.peers ?? []) p.socket.close(4003,'Document deleted')
  }
  function close() { for (const ws of sockets.clients) ws.terminate(); sockets.close() }
  function notify(id:string,type:string) {
    for (const p of rooms.get(id)?.peers ?? []) send(p.socket,{type})
  }
  return {notify,ordered,attach,revoke,disconnect,deleted,online,close}
}
