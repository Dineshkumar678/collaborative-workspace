import {useEffect,useState} from 'react'
import {ConfirmModal} from './Modal'
import {request} from './Sharing'
import './history.css'

interface Version {id:string,label:string|null,author:string|null,at:string,source:string|null}
interface Props {id:string,open:boolean,role:string,revision:number,saved:boolean,close:()=>void}

export function useVersionHistory({id,open,role,revision,saved,close}:Props){
  const path='documents/'+id+'/versions'
  const [rows,setRows]=useState<Version[]>()
  const [label,setLabel]=useState('')
  const [selected,setSelected]=useState<string>()
  const [preview,setPreview]=useState<{id:string,text:string}>()
  const [confirming,setConfirming]=useState(false)
  const [busy,setBusy]=useState(false)
  const [error,setError]=useState('')
  const [refresh,setRefresh]=useState(0)
  const canEdit=role==='owner'||role==='editor'
  const numbers=new Map(rows?.map((v,i)=>[v.id,rows.length-i]))
  const current=open && selected && preview?.id===selected ? preview : undefined
  useEffect(()=>{
    if(!open){
      setConfirming(false);setSelected(undefined);setPreview(undefined);setRows(undefined);setError('')
      return
    }
    let live=true
    request(path).then(result=>{if(live)setRows(result)})
      .catch(()=>{if(live)setError('Unable to load versions.')})
    return ()=>{live=false}
  },[path,revision,refresh,open])
  useEffect(()=>{
    if(!open || !selected)return
    let live=true
    setError('')
    request(path+'/'+selected).then(({text})=>{if(live)setPreview({id:selected,text})})
      .catch(()=>{if(live){setError('Unable to load this version.');setSelected(undefined)}})
    return ()=>{live=false}
  },[path,selected,open])
  async function save(restore:boolean){
    if(busy || !canEdit || !saved)return
    if(restore && !current)return
    setBusy(true);setError('')
    try{
      if(restore){
        await request(path+'/'+current!.id+'/restore','POST',{})
        close()
      }else{
        await request(path,'POST',{label})
        setLabel('');setRefresh(n=>n+1)
      }
    }catch(e){setError((e as Error).message)}finally{setBusy(false)}
  }
  const sidebar=open && <aside className="versions-menu" aria-label="Version history">
    {confirming && current && canEdit && <ConfirmModal heading={'Restore version '+numbers.get(current.id)+'?'}
      action="Restore version" close={()=>setConfirming(false)} confirm={()=>{setConfirming(false);void save(true)}}>
      Everyone will see this version. The current text will stay available in version history.
    </ConfirmModal>}
    <div className="versions-heading">
      <h2>Version history</h2>
      <button aria-label="Close history" onClick={close}>×</button>
    </div>
    {error && <p role="alert">{error}</p>}
    <ul aria-label="Document versions">
      <li><button aria-current={!selected?'true':undefined} onClick={()=>setSelected(undefined)} disabled={busy}>
        <b>Current document</b><span>Live</span>
      </button></li>
      {rows?.map(v=>{
        const date=new Date(v.at)
        const time=date.toLocaleTimeString([],{hour:'2-digit',minute:'2-digit',hourCycle:'h23'})
        return <li key={v.id}>
          <button aria-current={selected===v.id?'true':undefined} disabled={busy}
            onClick={()=>setSelected(v.id)} title={date.toLocaleString()}>
            <b>v{numbers.get(v.id)} · <time dateTime={v.at}>{time}</time>{v.author && ' · '+v.author}</b>
            <span>{v.label?'Manual “'+v.label+'”':v.source?'Restored from v'+numbers.get(v.source):'Auto-save'}</span>
          </button>
        </li>
      })}
    </ul>
    {rows?.length===0 && <p>No saved versions yet.</p>}
    {canEdit && !selected && <form onSubmit={e=>{e.preventDefault();void save(false)}}>
      <input aria-label="Version name" placeholder="Name this version" value={label} onChange={e=>setLabel(e.target.value)}/>
      <button disabled={busy||!saved||!label.trim()||[...label.trim()].length>120}>Save version</button>
    </form>}
  </aside>
  return {sidebar,preview:current,number:current && numbers.get(current.id),loading:open && !!selected && !current,
    restore:current && canEdit && <button className="restore-action" aria-label="Restore this version" disabled={busy||!saved}
      onClick={()=>setConfirming(true)}>Restore</button>}
}
