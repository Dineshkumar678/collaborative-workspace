import { type ReactNode, useEffect, useState } from 'react'

import {Modal} from './Modal'
import './sharing.css'

export async function request(url: string, method = 'GET', data?: object) {
  const response = await fetch('/api/'+url,{method,headers:{'X-Workspace':'1','Content-Type':'application/json'},body:data && JSON.stringify(data)})
  if (!response.ok) {
    const data=await response.json().catch(()=>null)
    throw new Error(data?.error ?? (response.status===404?'This link is no longer available.':'Unable to complete this request.'))
  }
  return response.status === 204 ? null : response.json()
}

interface InvitationProps {
  token:string
  active:boolean
  busy:boolean
  canOpen:boolean
  signIn:()=>Promise<boolean|undefined>
  joined:(id:string)=>void
  children:ReactNode
}
export function Invitation({token,active,busy,canOpen,signIn,joined,children}:InvitationProps){
  const [preview,setPreview]=useState<{title:string,role:string,owner:string}>()
  const [error,setError]=useState('')
  const [opening,setOpening]=useState(false)
  useEffect(()=>{
    let live=true
    request('invitations/preview','POST',{token}).then(value=>{if(live)setPreview(value)})
      .catch(e=>{if(live)setError(e.message)})
    return ()=>{live=false}
  },[token])
  async function open(){
    setOpening(true);setError('')
    try{
      if(!active && !await signIn())return
      const result=await request('invitations/join','POST',{token})
      if(location.hash==='#/join/'+token)joined(result.id)
    }catch(e){setError((e as Error).message)}finally{setOpening(false)}
  }
  return <>
    {preview ? <form onSubmit={e=>{e.preventDefault();void open()}}>
      <h1>{preview.owner} shared “{preview.title}”</h1>
      <p>You will join as <span className="access-badge">{preview.role}</span></p>
      {children}
      <button disabled={busy || opening || !canOpen}>{opening?'Opening…':'Open document'}</button>
    </form> : !error && <p role="status">Checking invitation…</p>}
    {error && <p role="alert">{error}</p>}
    {(active || error) && <a href="/">Back to Folio</a>}
  </>
}

interface Link {id:string,role:string,created_at:string}
const roles={viewer:'View',commenter:'Comment',editor:'Edit'}
interface ShareProps {id:string,title:string,open:boolean,close:()=>void}
export function Sharing({id,title,open,close}:ShareProps) {
  const [links,setLinks]=useState<Link[]>([])
  const [role,setRole]=useState('viewer')
  const [issued,setIssued]=useState<{id:string,role:string,url:string}>()
  const [copied,setCopied]=useState(false)
  const [error,setError]=useState('')
  const [busy,setBusy]=useState(false)
  const path='documents/'+id+'/links'
  useEffect(()=>{
    if(!open)return
    let live=true
    setBusy(true);setError('');setCopied(false)
    request(path).then((rows:Link[])=>{
      if(!live)return
      setLinks(rows)
      setIssued(previous=>rows.some(link=>link.id===previous?.id)?previous:undefined)
    }).catch(e=>{if(live)setError(e.message)}).finally(()=>{if(live)setBusy(false)})
    return ()=>{live=false}
  },[open,path])
  if(!open)return null
  const current=issued?.role===role ? issued : undefined
  const others=links.filter(link=>link.id!==current?.id)
  async function change(linkId?:string){
    setBusy(true);setError('');setCopied(false)
    try{
      if(linkId){
        await request(path+'/'+linkId,'DELETE')
        setLinks(rows=>rows.filter(l=>l.id!==linkId))
        if(linkId===issued?.id)setIssued(undefined)
      }else{
        const link=await request(path,'POST',{role})
        setIssued({id:link.id,role,url:location.origin+'/#/join/'+link.token})
        setLinks(rows=>[...rows,{id:link.id,role,created_at:new Date().toISOString()}])
      }
    }catch(e){setError((e as Error).message)}finally{setBusy(false)}
  }
  async function copy(url:string){
    try{await navigator.clipboard.writeText(url);setCopied(true);setError('')}
    catch{setError('Select the link and copy it manually.')}
  }
  return <Modal className="sharing" label="share-heading" close={close}>
    <button className="share-close" aria-label="Close sharing" onClick={close}>×</button>
    <h2 id="share-heading">Share “{title}”</h2>
    <div id="link-role">Anyone with the link can</div>
    <div className="share-roles" role="group" aria-labelledby="link-role">
      {Object.entries(roles).map(([key,label])=><button key={key} disabled={busy}
        aria-pressed={key===role} onClick={()=>{setRole(key);setCopied(false);setError('')}}>{label}</button>)}
    </div>
    <div className="link-label">Link</div>
    {current ? <div className="copy-link">
      <input aria-label="New sharing link" readOnly value={current.url} onFocus={e=>e.target.select()}/>
      <button onClick={()=>copy(current.url)}>{copied?'Copied':'Copy'}</button>
    </div> : <button className="issue-link" disabled={busy} onClick={()=>change()}>Create link</button>}
    <p>Revoking removes access for everyone who joined with this link.</p>
    {current && <div className="link-actions">
      <button disabled={busy} className="quiet" onClick={()=>change()}>New link</button>
      <button disabled={busy} className="revoke" onClick={()=>change(current.id)}>Revoke link</button>
    </div>}
    {others.length>0 && <div className="other-links">
      <b>Other active links</b>
      {others.map(link=><div key={link.id}>
        <span>{link.role} · {new Date(link.created_at).toLocaleString()}</span>
        <button className="revoke" disabled={busy} onClick={()=>change(link.id)}>Revoke link</button>
      </div>)}
    </div>}
    {error && <p role="alert">{error}</p>}
  </Modal>
}
