import { useEffect } from 'react'

export function useDashboardEvents(refresh: () => void, onExpired: () => void) {
  useEffect(() => {
    let retry: number | undefined
    let delay = 1000
    let socket: WebSocket
    let active = true
    // A slow socket must not block the initial HTTP list indefinitely.
    const fallback = window.setTimeout(refresh, 1500)
    function connect() {
      const url = new URL('/api/dashboard', window.location.href)
      url.protocol = location.protocol === 'https:' ? 'wss:' : 'ws:'
      socket = new WebSocket(url)
      socket.onmessage = event => {
        if (!active) return
        const message = JSON.parse(event.data)
        if (message.type === 'ready') {
          window.clearTimeout(fallback)
          delay = 1000
          refresh()
        } else if (message.type === 'documents_changed') refresh()
      }
      socket.onclose = event => {
        if (!active) return
        if (event.code === 4001) {
          window.clearTimeout(fallback)
          onExpired()
          return
        }
        retry = window.setTimeout(connect, delay + Math.random() * 300)
        delay = Math.min(delay * 2, 30000)
      }
    }
    connect()
    return () => {
      active = false
      window.clearTimeout(retry)
      window.clearTimeout(fallback)
      socket.close()
    }
  }, [refresh, onExpired])
}
