import {useEffect,useState} from 'react'
import {createPortal} from 'react-dom'
import {request} from './Sharing'
import './comments.css'

const postedAt=new Intl.DateTimeFormat(undefined,{dateStyle:'medium',timeStyle:'short'})

export interface Selection {start:string,end:string,quote:string}
interface Thread extends Selection {id:string,resolved:boolean,mine:boolean,messages:{id:string,body:string,author:string,at:string}[]}
interface Props {
  composer:HTMLElement
  onCount:(count:number)=>void
  id:string
  role:string
  revision:number
  selection:Selection|null
  dismiss:()=>void
  locate:(t:Selection,jump?:boolean)=>boolean
}

export function Discussions({composer,onCount,id,role,revision,selection,dismiss,locate}:Props) {
  const path='documents/'+id+'/threads'
  const [threads,setThreads]=useState<Thread[]>([])
  const [body,setBody]=useState('')
  const [reply,setReply]=useState('')
  const [replyTo,setReplyTo]=useState('')
  const [error,setError]=useState('')
  const [busy,setBusy]=useState(false)
  const [refresh,setRefresh]=useState(0)
  useEffect(()=>{
    let active=true
    request(path).then(rows=>{
      if(active){
        setThreads(rows)
        onCount(rows.filter((t:Thread)=>!t.resolved).length)
      }
    }).catch(()=>{if(active)setError('Unable to load discussions.')})
    return ()=>{active=false}
  },[path,revision,refresh,onCount])
  const write=role==='commenter'||role==='editor'||role==='owner'
  async function submit(url:string,data:object,done?:()=>void) {
    setBusy(true);setError('')
    try {await request(url,'POST',data);done?.();setRefresh(v=>v+1)}
    catch(e){setError((e as Error).message)} finally {setBusy(false)}
  }
  function cancelReply(){setReplyTo('');setReply('')}
  function cancelComment(){dismiss();setBody('')}
  function message(value:string,change:(s:string)=>void,placeholder:string){
    return <textarea aria-label="Discussion message" rows={1} placeholder={placeholder} value={value}
      disabled={busy} maxLength={2000} onChange={e=>change(e.target.value)}/>
  }
  return <section className="comments"><h2>Comments</h2>
    {selection && write && createPortal(
      <div className="inline-composer">
        <form onSubmit={e=>{e.preventDefault();void submit(path,{...selection,body},cancelComment)}}>
          <label>Add a comment{message(body,setBody,'Write a comment…')}</label>
          <button disabled={busy||!body.trim()}>Comment</button>
          <button type="button" className="text-action" onClick={cancelComment}>Cancel</button>
        </form>
      </div>,composer)}
    {error && <p role="alert">{error}</p>}
    {!threads.length && <p>{write?'Select text and choose the comment icon to start a discussion.':'No comments yet.'}</p>}
    {threads.map(t=>{
      const orphan=!locate(t)
      return <article className="thread" key={t.id} data-orphan={orphan} data-resolved={t.resolved}>
        {t.messages.map((m,index)=><div className="thread-message" key={m.id}>
          <div className="thread-meta"><span>{m.author}</span>
            {index===0 && <> · {orphan ? <strong>Orphaned</strong> :
              <button className="quote" aria-label="Show passage" title={t.quote} onClick={()=>{dismiss();locate(t,true)}}>on “{t.quote}”</button>}</>}
          </div>
          <time dateTime={m.at} title={new Date(m.at).toLocaleString()}>{postedAt.format(new Date(m.at))}</time>
          <p>{m.body}</p>
        </div>)}
        {orphan && <div className="original">Original text: “<span>{t.quote}</span>” (deleted)</div>}
        {t.resolved ? <button disabled className="resolved">
          <svg aria-hidden="true" width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="2"><path d="m2 8 4 4 8-8"/></svg>
          Resolved</button> : write && <>
          {replyTo===t.id ? <form onSubmit={e=>{e.preventDefault();void submit(path+'/'+t.id+'/replies',{body:reply},cancelReply)}}>
            {message(reply,setReply,'Write a reply…')}
            <button disabled={busy||!reply.trim()}>Post reply</button>
            <button type="button" className="text-action" onClick={cancelReply}>Cancel</button>
          </form> : <div className="thread-actions">
            <button className="text-action" onClick={()=>{dismiss();setReplyTo(t.id);setReply('')}}>Reply</button>
            {(role!=='commenter'||t.mine) && <button className="text-action" disabled={busy}
              onClick={()=>submit(path+'/'+t.id+'/resolve',{})}>Resolve</button>}
          </div>}
        </>}
      </article>
    })}
  </section>
}
