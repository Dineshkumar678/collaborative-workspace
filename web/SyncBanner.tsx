import {useState} from 'react'
import {ConfirmModal} from './Modal'
import {downloadMarkdown} from './markdown'
import {discardBlocked,type BlockedChanges} from './offline'

const reasons={
  restore:'An earlier version was restored.',
  permission:'Your editing access changed.',
  unavailable:'This document is no longer available to you.'
}

function BlockedNotice({item}:{item:BlockedChanges}){
  const [confirm,setConfirm]=useState(false)
  const [error,setError]=useState(false)
  const [copy,setCopy]=useState<'idle'|'copied'|'manual'>('idle')
  const title=item.title || 'Document '+item.id.slice(-6)
  async function copyText(){
    try{
      await navigator.clipboard.writeText(item.text)
      setCopy('copied')
    }catch{setCopy('manual')}
  }
  async function discard(){
    setConfirm(false)
    try{await discardBlocked(item)}catch{setError(true)}
  }
  return <div className="blocked-notice">
    <div className="sync-notice">
      <div role="status" className="blocked-summary">
        <strong>Sync blocked</strong> · {title}
        {item.blockedAt && <time dateTime={new Date(item.blockedAt).toISOString()}> · {new Date(item.blockedAt).toLocaleString()}</time>}
        <div>{item.reason && reasons[item.reason]} Your local copy won’t sync automatically.</div>
      </div>
      <div className="blocked-actions">
        <button onClick={copyText}>{copy==='copied'?'Copied':'Copy'}</button>
        <button onClick={()=>downloadMarkdown('Unsynced - '+title,item.text)}>Download Markdown</button>
        <button className="discard-local" onClick={()=>setConfirm(true)}>Discard</button>
      </div>
    </div>
    {copy==='manual' && <label>Clipboard unavailable. Select and copy the text below.
      <textarea readOnly autoFocus onFocus={event=>event.currentTarget.select()} value={item.text}/>
    </label>}
    {error && <p role="alert">Couldn’t discard these changes. Please try again.</p>}
    {confirm && <ConfirmModal heading="Discard unsynced changes?" action="Discard changes" danger
      close={()=>setConfirm(false)} confirm={discard}>
      This permanently removes the unsynced copy of <strong>{title}</strong> from this browser.
      The shared document will stay unchanged.
    </ConfirmModal>}
  </div>
}

export function SyncBanner({offline=false,blocked}:{offline?:boolean,blocked:BlockedChanges[]}){
  if(!offline && !blocked.length)return null
  return <div className="offline-banner">
    {offline && <div role="status">You are offline. Keep editing. Changes sync when you reconnect.</div>}
    {blocked.map(item=><BlockedNotice key={item.key} item={item}/>)}
  </div>
}
