import {useEffect,useState} from 'react'
import {request} from './Sharing'

interface Version {id:string,label:string|null,author:string|null,at:string,source:string|null}
export function History({id,role,revision,saved}:{id:string,role:string,revision:number,saved:boolean}){
  const path='documents/'+id+'/versions'
  const [open,setOpen]=useState(false)
  const [rows,setRows]=useState<Version[]>([])
  const [label,setLabel]=useState('')
  const [preview,setPreview]=useState<{id:string,text:string}>()
  const [busy,setBusy]=useState(false)
  const [error,setError]=useState('')
  const [refresh,setRefresh]=useState(0)
  const canEdit=role==='owner'||role==='editor'
  useEffect(()=>{
    if(!open)return
    let live=true
    request(path).then(result=>{if(live)setRows(result)}).catch(()=>{if(live)setError('Unable to load versions.')})
    return ()=>{live=false}
  },[path,open,revision,refresh])
  async function action(work:()=>Promise<void>){
    setBusy(true);setError('')
    try{await work();setRefresh(v=>v+1)}catch(e){setError((e as Error).message)}finally{setBusy(false)}
  }
  return <section><button className="quiet" aria-expanded={open} onClick={()=>setOpen(!open)}>Version history</button>
    {open && <><h2>Version history</h2>
      {canEdit && <form onSubmit={e=>{e.preventDefault();void action(async()=>{await request(path,'POST',{label});setLabel('')})}}>
        <label>Version name<input value={label} onChange={e=>setLabel(e.target.value)}/></label>
        <button disabled={busy||!saved||!label.trim()||[...label.trim()].length>120}>Save version</button>
      </form>}
      {!rows.length && <p>No saved versions yet.</p>}
      <ul>{rows.map(v=><li key={v.id}><b>{v.label ?? (v.source?'Restored from #'+v.source:'Automatic save')}</b> · {new Date(v.at).toLocaleString()} {v.author && ' · '+v.author}
        <button disabled={busy} onClick={()=>action(async()=>{setPreview({id:v.id,...await request(path+'/'+v.id)})})}>Preview</button>
      </li>)}</ul>
      {preview && <section><h3>Version preview</h3><pre>{preview.text}</pre>
        {canEdit && <button disabled={busy||!saved} onClick={()=>{if(confirm('Restore this version for everyone? The current text will remain in history.'))
          void action(async()=>{await request(path+'/'+preview.id+'/restore','POST',{});setPreview(undefined)})}}>Restore version</button>}
      </section>}
      {error && <p role="alert">{error}</p>}
    </>}
  </section>
}
