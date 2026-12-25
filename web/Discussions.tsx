import {useEffect,useState} from 'react'
import {request} from './Sharing'

export interface Selection {start:string,end:string,quote:string}
interface Thread extends Selection {id:string,resolved:boolean,mine:boolean,messages:{id:string,body:string,author:string,at:string}[]}
interface Props {onCount:(count:number)=>void,id:string,role:string,revision:number,selection:Selection|null,dismiss:()=>void,locate:(t:Selection,jump?:boolean)=>boolean}
export function Discussions({onCount,id,role,revision,selection,dismiss,locate}:Props) {
  const path='documents/'+id+'/threads'
  const [threads,setThreads]=useState<Thread[]>([])
  const [body,setBody]=useState('')
  const [target,setTarget]=useState<Selection|string|null>(null)
  const [error,setError]=useState('')
  const [busy,setBusy]=useState(false)
  const [refresh,setRefresh]=useState(0)
  useEffect(()=>{
    let active=true
    request(path).then(rows=>{if(active){setThreads(rows);onCount(rows.filter((t:Thread)=>!t.resolved).length)}}).catch(()=>{if(active)setError('Unable to load discussions.')})
    return ()=>{active=false}
  },[path,revision,refresh,onCount])
  const write=role==='commenter'||role==='editor'||role==='owner'
  const activeTarget=target ?? selection
  async function submit(url:string,data:object) {
    setBusy(true);setError('')
    try {await request(url,'POST',data);setTarget(null);dismiss();setBody('');setRefresh(v=>v+1)}
    catch(e){setError((e as Error).message)} finally {setBusy(false)}
  }
  return <section><h2>Comments</h2>
    {activeTarget && write && <form onSubmit={e=>{e.preventDefault();void submit(typeof activeTarget==='string'?path+'/'+activeTarget+'/replies':path,typeof activeTarget==='string'?{body}:{...activeTarget,body})}}>
      {typeof activeTarget!=='string' && <blockquote>{activeTarget.quote}</blockquote>}
      <label>Discussion message<textarea value={body} onChange={e=>{setTarget(activeTarget);setBody(e.target.value)}}/></label>
      <button disabled={busy||!body.trim()||[...body.trim()].length>2000}>Post message</button>
      <button type="button" className="quiet" onClick={()=>{setTarget(null);dismiss();setBody('')}}>Cancel</button>
    </form>}
    {threads.map(t=><article key={t.id}><blockquote>{t.quote}</blockquote>
      {locate(t) ? <button className="quiet" onClick={()=>locate(t,true)}>Show passage</button> : <span>Orphaned passage</span>}
      {t.resolved && <strong> Resolved</strong>}
      {t.messages.map(m=><p key={m.id}><b>{m.author}</b> <time dateTime={m.at}>{new Date(m.at).toLocaleString()}</time><br/>{m.body}</p>)}
      {!t.resolved && write && <button onClick={()=>{setTarget(t.id);setBody('')}}>Reply</button>}
      {!t.resolved && write && (role!=='commenter'||t.mine) && <button disabled={busy} onClick={()=>submit(path+'/'+t.id+'/resolve',{})}>Resolve</button>}
    </article>)}
    {error && <p role="alert">{error}</p>}
  </section>
}
