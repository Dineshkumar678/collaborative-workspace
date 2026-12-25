import {Brand} from './Brand'
import { type ReactNode, useId, lazy, Suspense, useCallback, useEffect, useRef, useState } from 'react'
import {SyncBanner} from './SyncBanner'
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

function cardDate(value:string,now:number) {
  const edited=new Date(value)
  const today=new Date(now)
  if(edited.toDateString()===today.toDateString())return edited.toLocaleTimeString(undefined,{hour:'numeric',minute:'2-digit'})
  return edited.toLocaleDateString(undefined,{month:'short',day:'numeric',year:edited.getFullYear()===today.getFullYear()?undefined:'numeric'})
}

function PagePreview({id}:{id:string}) {
  const [text,setText]=useState<string>()
  useEffect(()=>{
    const request=new AbortController()
    const load=()=>fetch('/api/documents/'+id+'/preview',{signal:request.signal,cache:'no-store'})
      .then(response=>{
        if(!response.ok)throw new Error()
        return response.json()
      })
      .then(data=>setText(data.text))
      .catch(()=>{if(!request.signal.aborted)setText('Preview unavailable')})
    void load()
    window.addEventListener('online',load)
    return ()=>{request.abort();window.removeEventListener('online',load)}
  },[id])
  return <div className="page-preview" aria-hidden="true"><div>{text}</div></div>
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
  const [grid,setGrid]=useState(()=>localStorage.getItem('folio-layout')!=='list')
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
    if (renaming === doc.id && sidebar===sidebarRename) return <form className="rename"
      onSubmit={event=>{
        event.preventDefault()
        event.currentTarget.querySelector('input')?.blur()
      }}>
      <input aria-label="Document title" autoFocus value={draft} disabled={saving}
        onKeyDown={event=>{
          if(event.key==='Escape' && !event.nativeEvent.isComposing){
            event.stopPropagation()
            setRenaming(undefined)
            setMessage('')
          }
        }}
        onBlur={()=>{
          const title=draft.trim()
          if(!title || title===doc.title) return setRenaming(undefined)
          if([...title].length>255){
            setMessage('Use at most 255 characters for the document title.')
            return
          }
          void save('PATCH',doc.id)
        }}
        onFocus={event=>event.currentTarget.select()} onChange={event=>setDraft(event.target.value)} />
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
  const libraryScroll=useRef<HTMLDivElement>(null)
  useEffect(()=>{libraryScroll.current?.scrollTo(0,0)},[activePage])
  const visible=matches.slice(offset,offset+pageSize)
  useEffect(()=>{
    if(rows)setPage(previous=>Math.min(previous,pages))
    if(!selected && renaming && !visible.some(doc=>doc.id===renaming))setRenaming(undefined)
  },[rows,pages,selected,renaming,activePage,filter])
  const target=rows?.find(doc=>doc.id===deleting && doc.role==='owner')
  // Older sessions stored drafts in sessionStorage before IndexedDB recovery.
  const legacyPrefix='folio-draft:'+name+':'
  const drafts=[...localDrafts,...Object.keys(sessionStorage)
    .filter(key=>key.startsWith(legacyPrefix))
    .map(key=>({key,id:key.slice(legacyPrefix.length),text:sessionStorage.getItem(key) ?? ''}))]
  const feedback = <>
    {target && <ConfirmModal heading="Delete document?" action="Delete document" danger
      close={()=>setDeleting(undefined)} confirm={()=>{setDeleting(undefined);void save('DELETE',target.id)}}>
      This permanently deletes <strong>“{target.title}”</strong> for everyone. This cannot be undone.
    </ConfirmModal>}
    {message && <p role="alert">{message}</p>}
    {failed && <p role="alert">{rows ? 'Couldn’t refresh. This list may be outdated.' : 'Couldn’t load your documents.'}</p>}
    {busy && !rows && <p role="status">Loading documents…</p>}
  </>
  if (current) return <Suspense fallback={<p>Opening editor…</p>}>
    <Editor drafts={drafts.filter(d=>d.id===current.id)} key={current.id} id={current.id} title={current.title} name={name} updatedAt={current.updatedAt}
      titleControl={<>
        <button className="editor-home" aria-label="Home" title="Home" disabled={saving} onClick={home}>
          <Brand compact/>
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
      <Brand/>
      <h1>Your documents</h1>
      <button className="new-document" disabled={saving || busy || !!renaming} onClick={() => save('POST')}>+ New document</button>
      <Popup label={'Account for '+name} icon={Array.from(name)[0].toUpperCase()}>
        <strong>{name}</strong>
        <button disabled={busy || saving} onClick={load}>Refresh</button>
        <button onClick={signOut}>Sign out</button>
      </Popup>
    </div>
    <div className="library-scroll" ref={libraryScroll}>
    <div className="library-body">
    {failed && <button className="quiet" onClick={load}>Try again</button>}
    {feedback}
    {rows && <SyncBanner drafts={drafts.filter(d=>!rows.some(doc=>doc.id===d.id))}/>}
    {rows?.length === 0 && <div className="empty"><p>Your document list is empty.</p>
      <span>Create a private document to get started.</span></div>}
    {!!rows?.length && <>
      <div className="library-toolbar">
      <div className="library-search">
        <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true">
          <circle cx="10" cy="10" r="7"/><path d="m15 15 6 6"/>
        </svg>
        <input type="search" aria-label="Search documents" placeholder="Search documents" value={query}
          onChange={event=>{setQuery(event.target.value);setPage(1)}}/>
      </div>
      <div className="layout-picker" role="group" aria-label="Document layout">
        {['Grid','List'].map(layout=><button key={layout} aria-label={layout+' view'} title={layout+' view'}
          aria-pressed={grid===(layout==='Grid')} onClick={()=>{
            setGrid(layout==='Grid')
            localStorage.setItem('folio-layout',layout.toLowerCase())
          }}>
          <svg aria-hidden="true" width="19" height="19" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round">
            {layout==='Grid' ? [3,14].flatMap(x=>[3,14].map(y=><rect key={x+','+y} x={x} y={y} width="7" height="7" rx="1.5"/>))
              : <path d="M4 5h1m4 0h11M4 12h1m4 0h11M4 19h1m4 0h11"/>}
          </svg>
        </button>)}
      </div>
      </div>
      {!matches.length && <p role="status">No matching documents. Try another title.</p>}
      {!grid && !!matches.length && <div className="library-grid column-labels" aria-hidden="true">
        <span>Title</span><span>Owner</span><span>Last edited</span><span>Your role</span><span>Online</span>
      </div>}
      <ul className={grid ? "library-cards" : "library-list"} aria-label="Documents">{visible.map(doc => {
        const owner=doc.role==='owner'?'You':doc.owner.displayName
        const open=()=>{setRenaming(undefined);setSelected(doc.id)}
        const age=lastEdit(doc.updatedAt,now)
        return <li key={doc.id}>
          <div className={grid ? "document-row document-card" : "library-grid document-row"}>
            {grid && <PagePreview key={doc.updatedAt} id={doc.id}/>}
            {renaming===doc.id ? controls(doc) : <button className="document-title" title={doc.title} disabled={saving} onClick={open}>{doc.title}</button>}
            {!grid && <span className="owner-name" title={doc.owner.displayName}><span className="mobile-label">Owner </span>{owner}</span>}
            <time dateTime={doc.updatedAt} title={new Date(doc.updatedAt).toLocaleString()}>
              {grid ? <>
                <svg width="17" height="17" viewBox="0 0 18 18" aria-hidden="true"><rect width="18" height="18" rx="4" fill="var(--accent)"/><path d="M4 7h10M4 11h6" stroke="white" strokeWidth="1.6" strokeLinecap="round"/></svg>
                <span>Edited {cardDate(doc.updatedAt,now)}</span>
              </> : <><span className="mobile-label">Last edited </span>{age==='yesterday'?'Yesterday':age}</>}
            </time>
            {!grid && <div><span className="mobile-label">Your role </span><span className="access-badge" data-role={doc.role}>{doc.role}</span></div>}
            {(!grid || doc.onlineUsers.length>0) && <div className="online-cell">
              <span className="mobile-label">Online </span>
              {doc.onlineUsers.length ? <ul aria-label="Online participants">{doc.onlineUsers.map(user=>
                <li key={user.id} className="avatar" title={user.displayName} aria-label={user.displayName}
                  style={{backgroundColor:user.color}}>{Array.from(user.displayName)[0].toUpperCase()}</li>
              )}</ul> : <span aria-label="Nobody online">–</span>}
            </div>}
            <div className="row-menu">
              {renaming!==doc.id && <Popup label={'Actions for '+doc.title} icon={grid?'⋮':'⋯'}>
                {doc.role==='owner'?controls(doc):<button onClick={open}>Open document</button>}
              </Popup>}
            </div>
          </div>
        </li>
      })}</ul>
    </>}
    </div>
    </div>
    {pages>1 && <nav className="pagination" aria-label="Document pages">
        <button disabled={activePage===1 || saving} onClick={()=>setPage(activePage-1)}>Previous</button>
        <span aria-live="polite">Page {activePage} of {pages}</span>
        <button disabled={activePage===pages || saving} onClick={()=>setPage(activePage+1)}>Next</button>
    </nav>}
  </div>
}
