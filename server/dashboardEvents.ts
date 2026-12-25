import type { Server } from 'node:http'
import { parseCookie } from 'cookie'
import { WebSocket, WebSocketServer } from 'ws'
import { sessions, type Accounts } from './accounts.js'
import type { Documents } from './documents.js'

interface Tab {
  userId: string
  documents: Set<string>
  alive: boolean
}

export function dashboardEvents(accounts: Accounts, documents: Documents, secure: boolean) {
  const auth = sessions(accounts)
  const tabs = new Map<WebSocket, Tab>()
  const sockets = new WebSocketServer({ noServer: true, maxPayload: 1024 })

  function attach(server: Server) {
    server.on('upgrade', (request, stream, head) => {
      if (request.url?.startsWith('/api/editor/')) return
      stream.on('error', () => stream.destroy())
      const origin = (secure ? 'https://' : 'http://') + request.headers.host
      if (request.url !== '/api/dashboard' || request.headers.origin !== origin) {
        stream.destroy()
        return
      }
      const cookie = parseCookie(request.headers.cookie ?? '').workspace
      sockets.handleUpgrade(request, stream, head, socket => {
        socket.on('error', () => socket.terminate())
        socket.on('close', () => tabs.delete(socket))
        socket.on('message', () => socket.close(1008))
        async function subscribe() {
          const user = await auth.current(cookie)
          if (!user) return socket.close(4001)
          const rows = await documents.list(user.id)
          if (socket.readyState !== WebSocket.OPEN) return
          const tab = { userId: user.id, documents: new Set(rows.map(row => row.id)), alive: true }
          tabs.set(socket, tab)
          const expiry = setTimeout(() => socket.close(4001), Math.max(0, user.expiresAt - Date.now()))
          socket.once('close', () => clearTimeout(expiry))
          socket.on('pong', () => { tab.alive = true })
          socket.send(JSON.stringify({type: 'ready'}))
        }
        void subscribe().catch(() => socket.close(1011))
      })
    })
    const heartbeat = setInterval(() => {
      for (const [socket, tab] of tabs) {
        if (!tab.alive) socket.terminate()
        else {
          tab.alive = false
          socket.ping()
        }
      }
    }, 30000)
    server.once('close', () => clearInterval(heartbeat))
  }

  // Send an invalidation only. Each tab refetches its authorized REST list.
  function changed(ownerId: string, documentId: string, deleted = false) {
    for (const [socket, tab] of tabs) {
      if (tab.userId !== ownerId && !tab.documents.has(documentId)) continue
      if (deleted) tab.documents.delete(documentId)
      else tab.documents.add(documentId)
      if (socket.readyState === WebSocket.OPEN) socket.send(JSON.stringify({type: 'documents_changed'}))
    }
  }

  function disconnect(userId: string) {
    for (const [socket, tab] of tabs) if (tab.userId === userId) socket.close(4001)
  }

  function close() {
    for (const socket of sockets.clients) socket.terminate()
    sockets.close()
  }
  return {attach, changed, disconnect, close}
}
