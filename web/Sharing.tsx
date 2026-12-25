import { useEffect, useState } from 'react'

export async function request(url: string, method = 'GET', data?: object) {
  const response = await fetch('/api/'+url,{method,headers:{'X-Workspace':'1','Content-Type':'application/json'},body:data && JSON.stringify(data)})
  if (!response.ok) {
    const data=await response.json().catch(()=>null)
    throw new Error(data?.error ?? (response.status===404?'This link is no longer available.':'Unable to complete this request.'))
  }
  return response.status === 204 ? null : response.json()
}

export function Invitation({active,joined}:{active:boolean,joined:(id:string)=>void}) {
  const token = location.hash.slice('#/join/'.length)
  const [preview,setPreview] = useState<{title:string,role:string}>()
  const [error,setError] = useState('')
  useEffect(() => { let live=true
    request('invitations/preview','POST',{token}).then(value => live && setPreview(value)).catch(e => live && setError(e.message))
    return () => {live=false}
  },[token])
  return <section>{error ? <p role="alert">{error}</p> : preview ? <>
    <h2>Invitation to {preview.title}</h2><p>Shared with {preview.role} access.</p>
    {active && <button onClick={() => request('invitations/join','POST',{token}).then(r => joined(r.id)).catch(e => setError(e.message))}>Join document</button>}
  </> : <p>Checking invitation…</p>}</section>
}

interface Link {id:string,role:string,created_at:string}
export function Sharing({id}:{id:string}) {
  const [open,setOpen] = useState(false)
  const [links,setLinks] = useState<Link[]>([])
  const [role,setRole] = useState('viewer')
  const [issued,setIssued] = useState('')
  const [error,setError] = useState('')
  const [busy,setBusy] = useState(false)
  const path = 'documents/'+id+'/links'
  async function run(action:()=>Promise<void>) {
    setBusy(true); setError('')
    try { await action(); setLinks(await request(path)) } catch(e) { setError((e as Error).message) }
    finally { setBusy(false) }
  }
  return <section><button className="quiet" onClick={() => {setOpen(!open); if (!open) void run(async()=>{})}}>Share</button>
    {open && <><h2>Sharing links</h2>
      <label>Link role <select value={role} onChange={e=>setRole(e.target.value)}>
        {['viewer','commenter','editor'].map(r=><option key={r}>{r}</option>)}</select></label>
      <button disabled={busy} onClick={()=>run(async()=>{const link=await request(path,'POST',{role}); setIssued(location.origin+'/#/join/'+link.token)})}>Create link</button>
      {issued && <><input aria-label="New sharing link" readOnly value={issued} onFocus={e=>e.target.select()}/>
        <button onClick={()=>navigator.clipboard.writeText(issued).catch(()=>setError('Select the link and copy it manually.'))}>Copy link</button></>}
      <ul>{links.map(link=><li key={link.id}>{link.role} · {new Date(link.created_at).toLocaleString()} <button disabled={busy} onClick={()=>run(async()=>{await request(path+'/'+link.id,'DELETE');setIssued('')})}>Revoke</button></li>)}</ul>
      {error && <p role="alert">{error}</p>}</>}
  </section>
}
