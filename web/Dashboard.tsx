import { lazy, Suspense, useCallback, useEffect, useRef, useState } from 'react'
import { useDashboardEvents } from './useDashboardEvents'
import type { DocumentSummary } from '../server/documents'

import {cachedList,draftsFor,reconcile} from './offline'
import { Participants } from './Participants'
import { Sharing } from './Sharing'
const Editor = lazy(async () => ({default:(await import('./Editor')).Editor}))

const relative = new Intl.RelativeTimeFormat(undefined, { numeric: 'auto' })

function lastEdit(value: string, now: number) {
  const minutes = Math.max(0, Math.floor((now - Date.parse(value)) / 60000))
  if (minutes < 1) return 'Just now'
  if (minutes < 60) return relative.format(-minutes, 'minute')
  if (minutes < 1440) return relative.format(-Math.floor(minutes / 60), 'hour')
  return relative.format(-Math.floor(minutes / 1440), 'day')
}

export function Dashboard({ name, onExpired, initial }: { initial?:string, name: string, onExpired: () => void }) {
  const [rows, setRows] = useState<DocumentSummary[]>()
  const [localDrafts,setLocalDrafts]=useState<Awaited<ReturnType<typeof draftsFor>>>([])
  useEffect(()=>{
    let active=true
    const loadDrafts=()=>void draftsFor(name).then(d=>{if(active)setLocalDrafts(d)}).catch(()=>{})
    loadDrafts();window.addEventListener('folio-drafts',loadDrafts)
    return ()=>{active=false;window.removeEventListener('folio-drafts',loadDrafts)}
  },[name])
  const [failed, setFailed] = useState(false)
  const [busy, setBusy] = useState(true)
  const [now, setNow] = useState(Date.now)
  const [selected, setSelected] = useState<string | undefined>(initial)
  const [renaming, setRenaming] = useState<string>()
  const [draft, setDraft] = useState('')
  const [message, setMessage] = useState('')
  const [saving, setSaving] = useState(false)
  const writing = useRef(false)
  const refreshPending = useRef(false)
  const pending = useRef<AbortController | null>(null)
  const load = useCallback(async () => {
    pending.current?.abort()
    const request = new AbortController()
    pending.current = request
    setBusy(true)
    setFailed(false)
    try {
      const response = await fetch('/api/documents', {signal: request.signal})
      if (request.signal.aborted) return
      if (response.status === 401) return onExpired()
      if (!response.ok) throw new Error('List unavailable')
      const data = await response.json()
      if (!request.signal.aborted) {
        localStorage.setItem('folio-list:'+name,JSON.stringify(data.documents))
        void reconcile(name,data.documents).catch(()=>{})
        setRows(data.documents)
        setSelected(id => data.documents.some((d: DocumentSummary) => d.id === id) ? id : undefined)
        setRenaming(id => data.documents.some((d: DocumentSummary) => d.id === id) ? id : undefined)
        setNow(Date.now())
      }
    } catch {
      if (!request.signal.aborted) {
        if(!navigator.onLine)setRows(previous=>previous ?? cachedList(name))
        setFailed(true)
      }
    } finally {
      if (pending.current === request) {
        pending.current = null
        setBusy(false)
      }
    }
  }, [onExpired,name])

  const refresh = useCallback(() => {
    if (writing.current) refreshPending.current = true
    else void load()
  }, [load])
  useDashboardEvents(refresh, onExpired)

  useEffect(() => {
    const tick = window.setInterval(() => setNow(Date.now()), 60000)
    return () => {
      pending.current?.abort()
      pending.current = null
      window.clearInterval(tick)
    }
  }, [load])

  const loaded = rows !== undefined
  useEffect(() => {
    if (!loaded) return
    window.addEventListener('online', refresh)
    return () => window.removeEventListener('online', refresh)
  }, [loaded, refresh])

  async function save(method: 'POST' | 'PATCH' | 'DELETE', id?: string) {
    if (writing.current) return
    writing.current = true
    setSaving(true)
    setMessage('')
    try {
      const response = await fetch(id ? '/api/documents/' + id : '/api/documents', {
        method,
        headers: {'X-Workspace': '1', 'Content-Type': 'application/json'},
        body: method === 'PATCH' ? JSON.stringify({title: draft}) : undefined
      })
      if (response.status === 401) return onExpired()
      if (!response.ok) {
        setMessage((await response.json()).error)
        if (response.status === 403) await load()
        return
      }
      if (method === 'DELETE') {
        setRows(previous => previous?.filter(doc => doc.id !== id))
        setSelected(undefined)
      } else {
        const result = await response.json()
        if (method === 'POST') setSelected(result.id)
        else setRows(previous => previous?.map(doc => doc.id === id ? {...doc, title: result.title} : doc))
      }
      setRenaming(undefined)
      refreshPending.current = false
      await load()
    } catch {
      setMessage('Couldn’t confirm the change. Check your documents before trying again.')
      refreshPending.current = navigator.onLine
    } finally {
      writing.current = false
      setSaving(false)
      if (refreshPending.current) {
        refreshPending.current = false
        void load()
      }
    }
  }

  function controls(doc: DocumentSummary) {
    if (doc.role !== 'owner') return null
    if (renaming === doc.id) return <form className="actions rename" onSubmit={event => {
      event.preventDefault()
      void save('PATCH', doc.id)
    }}>
      <input aria-label="Document title" autoFocus value={draft} disabled={saving}
        onFocus={event => event.currentTarget.select()} onChange={event => setDraft(event.target.value)} />
      <button disabled={saving || !draft.trim() || [...draft.trim()].length > 255}>{saving ? 'Saving…' : 'Save'}</button>
      <button type="button" className="quiet" disabled={saving} onClick={() => setRenaming(undefined)}>Cancel</button>
    </form>
    return <div className="actions">
      <button className="quiet" disabled={saving || !!renaming} onClick={() => {
        setDraft(doc.title)
        setRenaming(doc.id)
        setMessage('')
      }}>Rename</button>
      <button className="danger" disabled={saving || !!renaming} onClick={() => {
        if (window.confirm('Permanently delete “' + doc.title + '” for everyone? This cannot be undone.'))
          void save('DELETE', doc.id)
      }}>Delete</button>
    </div>
  }

  const current = rows?.find(doc => doc.id === selected)
  const feedback = <>
    {localDrafts.map(d=><details key={d.key}><summary>Local recovery draft</summary><textarea aria-label="Recovered text" readOnly value={d.text}/></details>)}
    {message && <p role="alert">{message}</p>}
    {failed && <p role="alert">{rows ? 'Couldn’t refresh. This list may be outdated.' : 'Couldn’t load your documents.'}</p>}
    {busy && <p role="status">{rows ? 'Refreshing…' : 'Loading documents…'}</p>}
  </>
  if (current) return <>
    <button className="quiet back" disabled={saving} onClick={() => { setRenaming(undefined); setSelected(undefined) }}>← All documents</button>
    <h1>{current.title}</h1>
    <p>Owned by {current.owner.displayName} · Last edited <time dateTime={current.updatedAt}>{lastEdit(current.updatedAt, now)}</time></p>
    {feedback}
    {failed && <button className="quiet" onClick={load}>Try again</button>}
    {controls(current)}
    <Suspense fallback={<p>Opening editor…</p>}><Editor key={current.id} id={current.id} title={current.title} name={name}/></Suspense>
    {current.role === 'owner' && <Sharing key={'share-'+current.id} id={current.id}/>}
  </>

  return <>
    <div className="toolbar">
      <h1>{name}’s documents</h1>
      <div className="actions">
        <button className="quiet" disabled={busy || saving} onClick={load}>{failed ? 'Try again' : 'Refresh'}</button>
        <button disabled={saving || busy || !!renaming} onClick={() => save('POST')}>New document</button>
      </div>
    </div>
    {feedback}
    {Object.keys(sessionStorage).filter(k=>k.startsWith('folio-draft:'+name+':')).map(key=><details key={key}><summary>Local recovery draft</summary>
      <textarea aria-label="Local recovery draft" readOnly value={sessionStorage.getItem(key) ?? ''}/></details>)}
    {rows?.length === 0 && <div className="empty"><p>Your document list is empty.</p>
      <span>Create a private document to get started.</span></div>}
    {!!rows?.length && <ul className="documents">{rows.map(doc => <li key={doc.id}>
      <div className="details">
        <button className="title" disabled={saving} onClick={() => { setRenaming(undefined); setSelected(doc.id) }}>{doc.title}</button>
        <span className="role">{doc.role}</span>
        <div className="meta">
          <span>Owned by {doc.owner.displayName}</span>
          <time dateTime={doc.updatedAt} title={new Date(doc.updatedAt).toLocaleString()}>Edited {lastEdit(doc.updatedAt, now).toLocaleLowerCase()}</time>
          {doc.onlineUsers.length ? <Participants people={doc.onlineUsers.map(u=>({name:u.displayName,color:u.color}))}/> : <span>0 online</span>}
        </div>
      </div>
      {controls(doc)}
    </li>)}</ul>}
  </>
}
