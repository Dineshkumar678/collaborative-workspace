import { type ReactNode, useId, lazy, Suspense, useCallback, useEffect, useRef, useState } from 'react'
import {ConfirmModal} from './Modal'
import { useDashboardEvents } from './useDashboardEvents'
import type { DocumentSummary } from '../server/documents'

import {cachedList,draftsFor,reconcile} from './offline'
import './dashboard.css'
import './editor.css'
const Editor = lazy(async () => ({default:(await import('./Editor')).Editor}))

const pageSize=10
const relative = new Intl.RelativeTimeFormat(undefined, { numeric: 'auto' })

function lastEdit(value: string, now: number) {
  const minutes = Math.max(0, Math.floor((now - Date.parse(value)) / 60000))
  if (minutes < 1) return 'Just now'
  if (minutes < 60) return relative.format(-minutes, 'minute')
  if (minutes < 1440) return relative.format(-Math.floor(minutes / 60), 'hour')
  return relative.format(-Math.floor(minutes / 1440), 'day')
}

function Popup({label,icon,children}:{label:string,icon:string,children:ReactNode}) {
  const id=useId()
  const trigger=useRef<HTMLButtonElement>(null)
  return <>
    <button ref={trigger} className="popup-trigger" aria-label={label} title={label} popoverTarget={id}>{icon}</button>
    <div id={id} className="document-popup" popover="auto" onToggle={event=>{
      const panel=event.currentTarget
      if(!panel.matches(':popover-open') || !trigger.current)return
      const anchor=trigger.current.getBoundingClientRect()
      panel.style.left=Math.max(8,anchor.right-panel.offsetWidth)+'px'
      panel.style.top=(anchor.bottom+panel.offsetHeight+8>innerHeight ?
        Math.max(8,anchor.top-panel.offsetHeight-4):anchor.bottom+4)+'px'
    }} onClick={event=>{
      if((event.target as Element).closest('button'))event.currentTarget.hidePopover()
    }}>{children}</div>
  </>
}

export function Dashboard({ name, onExpired, initial, signOut }: { signOut:()=>void, initial?:string, name: string, onExpired: () => void }) {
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
  const [deleting,setDeleting]=useState<string>()
  const [renaming, setRenaming] = useState<string>()
  const [sidebarRename,setSidebarRename]=useState(false)
  const [query,setQuery]=useState('')
  const [page,setPage]=useState(1)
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
        setSelected(active=>active===id?undefined:active)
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

  function beginRename(doc:DocumentSummary,sidebar=false){
    setSidebarRename(sidebar)
    setDraft(doc.title)
    setRenaming(doc.id)
    setMessage('')
  }
  function home(){
    setRenaming(undefined)
    setSelected(undefined)
  }
  function controls(doc: DocumentSummary,sidebar=false) {
    if (doc.role !== 'owner') return null
    if (renaming === doc.id && sidebar===sidebarRename) return <form className="rename" onSubmit={event => {
      event.preventDefault()
      void save('PATCH', doc.id)
    }}>
      <input aria-label="Document title" autoFocus
        onKeyDown={event=>{if(event.key==='Escape'){event.stopPropagation();setRenaming(undefined);setMessage('')}}} value={draft} disabled={saving}
        onFocus={event => event.currentTarget.select()} onChange={event => setDraft(event.target.value)} />
      <button aria-label="Save" title="Save (Enter)" disabled={saving || !draft.trim() || [...draft.trim()].length > 255}>✓</button>
      <button type="button" aria-label="Cancel" title="Cancel (Escape)" className="quiet" disabled={saving}
        onClick={() => {setRenaming(undefined);setMessage('')}}>×</button>
    </form>
    return <div className="document-actions">
      <button disabled={saving || !!renaming} onClick={()=>beginRename(doc,sidebar)}>
        <svg viewBox="0 0 24 24" aria-hidden="true">
          <path d="m14.5 5.5 4 4M4 16l12.6-12.6a2.83 2.83 0 0 1 4 4L8 20l-5 1zM13 21h8"/>
        </svg>
        Rename
      </button>
      <hr/>
      <button className="delete-action" disabled={saving || !!renaming} onClick={()=>setDeleting(doc.id)}>
        <svg viewBox="0 0 24 24" aria-hidden="true">
          <path d="M3 6h18M9 6V4a1 1 0 0 1 1-1h4a1 1 0 0 1 1 1v2M5 6l1 13a2 2 0 0 0 2 2h8a2 2 0 0 0 2-2l1-13M10 10v7m4-7v7"/>
        </svg>
        Delete
      </button>
    </div>
  }

  const current = rows?.find(doc => doc.id === selected)
  const filter=query.trim().toLowerCase()
  const matches=(rows ?? []).filter(doc=>doc.title.toLowerCase().includes(filter))
  const pages=Math.max(1,Math.ceil(matches.length/pageSize))
  const activePage=Math.min(page,pages)
  const offset=(activePage-1)*pageSize
  const visible=matches.slice(offset,offset+pageSize)
  useEffect(()=>{
    if(rows)setPage(previous=>Math.min(previous,pages))
    if(!selected && renaming && !visible.some(doc=>doc.id===renaming))setRenaming(undefined)
  },[rows,pages,selected,renaming,activePage,filter])
  const target=rows?.find(doc=>doc.id===deleting && doc.role==='owner')
  const feedback = <>
    {target && <ConfirmModal heading="Delete document?" action="Delete document" danger
      close={()=>setDeleting(undefined)} confirm={()=>{setDeleting(undefined);void save('DELETE',target.id)}}>
      This permanently deletes <strong>“{target.title}”</strong> for everyone. This cannot be undone.
    </ConfirmModal>}
    {localDrafts.map(d=><details key={d.key}><summary>Local recovery draft</summary><textarea aria-label="Recovered text" readOnly value={d.text}/></details>)}
    {message && <p role="alert">{message}</p>}
    {failed && <p role="alert">{rows ? 'Couldn’t refresh. This list may be outdated.' : 'Couldn’t load your documents.'}</p>}
    {busy && !rows && <p role="status">Loading documents…</p>}
  </>
  if (current) return <Suspense fallback={<p>Opening editor…</p>}>
    <Editor key={current.id} id={current.id} title={current.title} name={name} updatedAt={current.updatedAt}
      titleControl={<>
        <button className="editor-home" aria-label="Home" title="Home" disabled={saving} onClick={home}>
          <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinejoin="round" aria-hidden="true">
            <path d="M3 10 12 3l9 7v11h-6v-7H9v7H3z"/>
          </svg>
        </button>
        {current.role!=='owner' ? <strong>{current.title}</strong> : renaming===current.id && !sidebarRename ? controls(current) : <>
          <button className="rename-title" title="Rename document" disabled={saving || !!renaming} onClick={()=>beginRename(current)}>{current.title}</button>
          <Popup label="Document actions" icon="⋯">{controls(current)}</Popup>
        </>}
      </>}
      sidebar={<>
        <button aria-label="All documents" className="all-documents" disabled={saving}
          onClick={home}>Documents</button>
        <button className="create-document" disabled={saving || busy || !!renaming} onClick={()=>save('POST')}>+ New document</button>
        <div className="sidebar-documents">
          {rows?.map(doc=><div key={doc.id} className="sidebar-row">
            {sidebarRename && renaming===doc.id ? controls(doc,true) : <>
              <button className="sidebar-title" title={doc.title} aria-current={doc.id===current.id?'page':undefined}
                disabled={saving} onClick={()=>{setRenaming(undefined);setSelected(doc.id)}}>{doc.title}</button>
              {doc.role==='owner' && <Popup label={'Actions for '+doc.title} icon="⋯">{controls(doc,true)}</Popup>}
            </>}
          </div>)}
        </div>
      </>}
      feedback={<>
        {feedback}
        {failed && <button className="quiet" onClick={load}>Try again</button>}
      </>}/>
  </Suspense>

  return <div className="library">
    <div className="library-bar">
      <h1>Your documents</h1>
      <button className="new-document" disabled={saving || busy || !!renaming} onClick={() => save('POST')}>+ New document</button>
      <Popup label={'Account for '+name} icon={Array.from(name)[0].toUpperCase()}>
        <strong>{name}</strong>
        <button disabled={busy || saving} onClick={load}>Refresh</button>
        <button onClick={signOut}>Sign out</button>
      </Popup>
    </div>
    <div className="library-body">
    {failed && <button className="quiet" onClick={load}>Try again</button>}
    {feedback}
    {Object.keys(sessionStorage).filter(k=>k.startsWith('folio-draft:'+name+':')).map(key=><details key={key}><summary>Local recovery draft</summary>
      <textarea aria-label="Local recovery draft" readOnly value={sessionStorage.getItem(key) ?? ''}/></details>)}
    {rows?.length === 0 && <div className="empty"><p>Your document list is empty.</p>
      <span>Create a private document to get started.</span></div>}
    {!!rows?.length && <>
      <div className="library-search">
        <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true">
          <circle cx="10" cy="10" r="7"/><path d="m15 15 6 6"/>
        </svg>
        <input type="search" aria-label="Search documents" placeholder="Search documents" value={query}
          onChange={event=>{setQuery(event.target.value);setPage(1)}}/>
      </div>
      {!matches.length && <p role="status">No matching documents. Try another title.</p>}
      {!!matches.length && <div className="library-grid column-labels" aria-hidden="true">
        <span>Title</span><span>Owner</span><span>Last edited</span><span>Your role</span><span>Online</span>
      </div>}
      <ul className="library-list" aria-label="Documents">{visible.map(doc => {
        const owner=doc.role==='owner'?'You':doc.owner.displayName
        const open=()=>{setRenaming(undefined);setSelected(doc.id)}
        const age=lastEdit(doc.updatedAt,now)
        return <li key={doc.id}>
          <div className="library-grid document-row">
            {renaming===doc.id ? controls(doc) : <button className="document-title" title={doc.title} disabled={saving} onClick={open}>{doc.title}</button>}
            <span className="owner-name" title={doc.owner.displayName}><span className="mobile-label">Owner </span>{owner}</span>
            <time dateTime={doc.updatedAt} title={new Date(doc.updatedAt).toLocaleString()}>
              <span className="mobile-label">Last edited </span>{age==='yesterday'?'Yesterday':age}
            </time>
            <div><span className="mobile-label">Your role </span><span className="access-badge">{doc.role}</span></div>
            <div className="online-cell">
              <span className="mobile-label">Online </span>
              {doc.onlineUsers.length ? <ul aria-label="Online participants">{doc.onlineUsers.map(user=>
                <li key={user.id} className="avatar" title={user.displayName} aria-label={user.displayName}
                  style={{backgroundColor:user.color}}>{Array.from(user.displayName)[0].toUpperCase()}</li>
              )}</ul> : <span aria-label="Nobody online">–</span>}
            </div>
            <div className="row-menu">
              {renaming!==doc.id && <Popup label={'Actions for '+doc.title} icon="⋯">
                {doc.role==='owner'?controls(doc):<button onClick={open}>Open document</button>}
              </Popup>}
            </div>
          </div>
        </li>
      })}</ul>
      {pages>1 && <nav className="pagination" aria-label="Document pages">
        <button disabled={activePage===1 || saving} onClick={()=>setPage(activePage-1)}>Previous</button>
        <span aria-live="polite">Page {activePage} of {pages}</span>
        <button disabled={activePage===pages || saving} onClick={()=>setPage(activePage+1)}>Next</button>
      </nav>}
    </>}
    </div>
  </div>
}
