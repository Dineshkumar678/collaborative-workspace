import { useCallback, useEffect, useRef, useState } from 'react'
import { createRoot } from 'react-dom/client'
import { Invitation } from './Sharing'
import { Dashboard } from './Dashboard'
import './style.css'

function Workspace() {
  const [invite,setInvite] = useState(location.hash)
  const [documentId,setDocumentId] = useState<string>()
  useEffect(()=>{
    const change=()=>setInvite(location.hash)
    window.addEventListener('hashchange',change)
    return ()=>window.removeEventListener('hashchange',change)
  },[])
  const [name, setName] = useState('')
  const [active, setActive] = useState<string | null>()
  const [busy, setBusy] = useState(false)
  const [fieldError,setFieldError]=useState('')
  const [error, setError] = useState('')
  const pending = useRef(false)

  const session = useCallback(async (action: 'load' | 'join' | 'leave', displayName?: string) => {
    if (pending.current) return
    pending.current = true
    setBusy(true)
    if(action!=='load')setFieldError('')
    setError('')
    try {
      const response = await fetch(action === 'leave' ? '/api/sign-out' : '/api/session', {
        method: action === 'load' ? 'GET' : 'POST',
        headers: { 'Content-Type': 'application/json', 'X-Workspace': '1' },
        body: action === 'load' ? undefined : JSON.stringify({ displayName })
      })
      const result = await response.json()
      if (response.ok) {
        if(result.displayName)localStorage.setItem('folio-last-session',JSON.stringify({name:result.displayName,until:Number(response.headers.get('X-Session-Expires'))}))
        else localStorage.removeItem('folio-last-session')
        setActive(result.displayName)
        if (action !== 'load' || result.displayName) setName('')
        return true
      } else {
        if(action==='join' && response.status===409 && result.error==='That name is signed in right now. Choose another name.')
          setFieldError('“'+displayName?.trim()+'” is signed in right now. Choose another name.')
        else if(action==='join' && response.status===400)setFieldError(result.error)
        else setError(response.status >= 500 ? 'The workspace is unavailable. Please try again.' : result.error)
      }
    } catch {
      if(action==='load' && !navigator.onLine){
        const cached=JSON.parse(localStorage.getItem('folio-last-session') ?? 'null')
        if(cached?.until>Date.now()){setActive(cached.name);return}
      }
      setError('Could not reach the workspace. Check your connection and try again.')
    } finally {
      pending.current = false
      setBusy(false)
    }
  }, [])

  useEffect(() => {
    const reload = () => void session('load')
    reload()
    window.addEventListener('online', reload)
    window.addEventListener('focus', reload)
    return () => {window.removeEventListener('online', reload);window.removeEventListener('focus', reload)}
  }, [session])

  const expired = useCallback(() => {localStorage.removeItem('folio-last-session');setActive(null)}, [])
  const nameField=<>
      <label htmlFor="name">Display name</label>
      <input id="name" value={name} placeholder="Your name" autoComplete="nickname" required
        aria-invalid={!!fieldError} aria-describedby={fieldError ? 'name-error' : undefined}
        onChange={event => { setName(event.target.value); setFieldError(''); setError('') }} />
      {fieldError && <p id="name-error" role="alert">{fieldError}</p>}
  </>
  if(invite.startsWith('#/join/'))return <section className="signin-card invitation">
    <Invitation key={invite} token={invite.slice(7)} active={!!active} busy={busy || active===undefined}
      canOpen={!!active || !!name.trim()} signIn={()=>session('join',name)}
      joined={id=>{
        history.replaceState(null,'',location.pathname)
        setDocumentId(id);setInvite('')
      }}>
      {!active && active!==undefined && nameField}
    </Invitation>
    {error && <p role="alert">{error} <button onClick={()=>session('load')}>Try again</button></p>}
  </section>
  return <section className={active ? 'workspace' : 'signin-card'}>
    <header>
    <div className="brand">
      <svg width="30" height="32" viewBox="0 0 30 32" aria-hidden="true">
        <rect y="6" x="2" width="19" height="24" rx="4" fill="#abbfff" transform="rotate(-9 11 18)"/>
        <rect x="8" y="1" width="21" height="26" rx="4" fill="#3159df"/>
        <path d="M13 9H24 M13 14H21 M13 19H18" stroke="white" strokeWidth="2" strokeLinecap="round"/>
      </svg>Folio
    </div>
    {active && <button className="quiet" disabled={busy} onClick={() => session('leave')}>Sign out</button>}
    </header>
    {active === undefined ? (
      error ? <button onClick={() => session('load')}>Try again</button> : <p role="status">Opening your workspace…</p>
    ) : active ? <>
      <Dashboard key={active+(documentId ?? '')} initial={documentId} signOut={()=>session('leave')} name={active} onExpired={expired} />
    </> : <form onSubmit={event => { event.preventDefault(); void session('join', name) }}>
      <h1>Join the workspace</h1>
      {nameField}
      <button disabled={busy || !name.trim()}>{busy ? 'Joining…' : 'Continue'}</button>
    </form>}
    {error && <p id="message" role="alert">{error}</p>}
    {active && <small>Demo workspace · Sign out to release your name. Anyone can return with it after sign-out or expiry.</small>}
  </section>
}

createRoot(document.getElementById('app')!).render(<Workspace />)

if('serviceWorker' in navigator) void navigator.serviceWorker.register('/sw.js').catch(()=>{})
