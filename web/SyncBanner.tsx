import {useState} from 'react'

export type RecoveryDraft = {key:string,text:string}

export function SyncBanner({offline=false,drafts}:{offline?:boolean,drafts:RecoveryDraft[]}){
  const [expanded,setExpanded]=useState(false)
  if(!offline && !drafts.length)return null
  return <div className="offline-banner">
    <div className="sync-notice">
      <span role="status">
        {offline && 'You are offline. Keep editing. Changes sync when you reconnect.'}
        {drafts.length>0 && (offline?' Earlier changes':'Some changes')+' couldn’t sync and are saved on this device.'}
      </span>
      {drafts.length>0 && <button type="button" aria-expanded={expanded} onClick={()=>setExpanded(!expanded)}>
        {expanded?'Hide':'View'} {drafts.length===1?'draft':'drafts ('+drafts.length+')'}
      </button>}
    </div>
    {expanded && drafts.length>0 && <div className="sync-drafts">
      <p>Copy any text you want to keep. These drafts won’t sync automatically.</p>
      {drafts.map(d=><textarea key={d.key} aria-label="Recovered text" readOnly
        onFocus={event=>event.currentTarget.select()} value={d.text}/>)}
    </div>}
  </div>
}
