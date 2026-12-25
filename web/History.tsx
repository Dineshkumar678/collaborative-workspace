import {useEffect,useState} from 'react'
import {request} from './Sharing'
import {Modal} from './Modal'
import './history.css'

interface Version {id:string,label:string|null,author:string|null,at:string,source:string|null}
interface Props {id:string,title:string,role:string,revision:number,saved:boolean,close:()=>void}
export function History({id,title,role,revision,saved,close}:Props){
  const path='documents/'+id+'/versions'
  const [rows,setRows]=useState<Version[]>([])
  const [label,setLabel]=useState('')
  const [selected,setSelected]=useState<string>()
  const [preview,setPreview]=useState<{id:string,text:string}>()
  const [busy,setBusy]=useState(false)
  const [error,setError]=useState('')
  const [refresh,setRefresh]=useState(0)
  const canEdit=role==='owner'||role==='editor'
  const current=selected ?? rows[0]?.id
  const numbers=new Map(rows.map((v,i)=>[v.id,rows.length-i]))
  useEffect(()=>{
    let live=true
    request(path).then((result:Version[])=>{
      if(!live)return
      setRows(result)
      // A new save by a peer must not change the version being reviewed.
      setSelected(previous=>previous ?? result[0]?.id)
    }).catch(()=>{if(live)setError('Unable to load versions.')})
    return ()=>{live=false}
  },[path,revision,refresh])
  useEffect(()=>{
    if(!current)return
    let live=true
    setError('')
    request(path+'/'+current).then(({text})=>{if(live)setPreview({id:current,text})})
      .catch(()=>{if(live)setError('Unable to load this version.')})
    return ()=>{live=false}
  },[path,current,refresh])
  async function save(restore:boolean){
    if(busy || !canEdit || !saved)return
    if(restore && (!current || !confirm('Restore this version for everyone? The current text will remain in history.')))return
    setBusy(true);setError('')
    try{
      const result=await request(restore?path+'/'+current+'/restore':path,'POST',restore?{}:{label})
      if(restore){close();return}
      setLabel('');setSelected(result.id);setRefresh(n=>n+1)
    }catch(e){setError((e as Error).message)}finally{setBusy(false)}
  }
  return <Modal className="versions" label="versions-heading" close={close}>
    <div className="versions-bar">
      <h2 id="versions-heading" title={title}>Version history · {title}</h2>
      <button onClick={close}>Close</button>
    </div>
    <div className="versions-body">
      <div className="versions-menu">
        <ul aria-label="Document versions">{rows.map(v=>{
          const date=new Date(v.at)
          const time=date.toLocaleTimeString([],{hour:'2-digit',minute:'2-digit',hourCycle:'h23'})
          return <li key={v.id}>
            <button aria-current={current===v.id?'true':undefined} disabled={busy}
              onClick={()=>setSelected(v.id)} title={date.toLocaleString()}>
              <b>v{numbers.get(v.id)} · <time dateTime={v.at}>{time}</time>{v.author && ' · '+v.author}</b>
              <span>{v.label?'Manual “'+v.label+'”':v.source?'Restored from v'+numbers.get(v.source):'Auto-save'}</span>
            </button>
          </li>
        })}</ul>
        {canEdit && <form onSubmit={e=>{e.preventDefault();void save(false)}}>
          <label>Version name<input placeholder="Name this version" value={label} onChange={e=>setLabel(e.target.value)}/></label>
          <button disabled={busy||!saved||!label.trim()||[...label.trim()].length>120}>Save version</button>
        </form>}
      </div>
      <div className="version-page" key={current}>
        {error && <p role="alert">{error}</p>}
        {!current ? <p>No saved versions yet.</p> : preview?.id===current ? <>
          <div className="preview-status">Previewing v{numbers.get(current)} · read-only</div>
          <h1>{title}</h1>
          <pre>{preview.text}</pre>
          {canEdit && <button disabled={busy||!saved} onClick={()=>void save(true)}>Restore this version</button>}
        </> : !error && <p role="status">Loading preview…</p>}
      </div>
    </div>
  </Modal>
}
