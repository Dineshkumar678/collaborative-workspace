import { useEffect, useRef, useState } from 'react'
import { EditorState, Compartment } from '@codemirror/state'
import { EditorView, keymap } from '@codemirror/view'
import { defaultKeymap } from '@codemirror/commands'
import { History } from './History'
import { Discussions, type Selection } from './Discussions'
import * as Y from 'yjs'
import { Awareness, applyAwarenessUpdate, removeAwarenessStates } from 'y-protocols/awareness'
import * as enc from 'lib0/encoding'
import { yCollab, yUndoManagerKeymap } from 'y-codemirror.next'

const encode = (a: Uint8Array) => {
  let s = ''
  for (let i=0;i<a.length;i+=8192) s += String.fromCharCode(...a.subarray(i,i+8192))
  return btoa(s)
}
const decode = (s:string) => Uint8Array.from(atob(s),c=>c.charCodeAt(0))
interface Presence {client:number,name:string,color:string,cursor:unknown}

export function Editor({id,title,name}:{id:string,title:string,name:string}) {
  const host = useRef<HTMLDivElement>(null)
  const actions = useRef<{undo:()=>void,redo:()=>void,text:()=>string,selection:()=>Selection|null,locate:(t:Selection,jump?:boolean)=>boolean} | undefined>(undefined)
  const [status,setStatus] = useState('Connecting…')
  const [role,setRole] = useState('')
  const marker=useRef<string|null>(null)
  const [replica,setReplica]=useState(0)
  const [historyRevision,refreshHistory]=useState(0)
  const [discussionRevision,refreshDiscussions]=useState(0)
  const [,refreshAnchors]=useState(0)
  const [names,setNames] = useState<string[]>([])
  useEffect(()=>{
    const doc = new Y.Doc()
    const text = doc.getText('body')
    const awareness = new Awareness(doc)
    const manager = new Y.UndoManager(text,{captureTimeout:1000})
    const permission = new Compartment()
    const permissions = (write:boolean) => [EditorState.readOnly.of(!write),EditorView.editable.of(write), keymap.of(write ? yUndoManagerKeymap : [])]
    const view = new EditorView({parent:host.current!,extensions:[
      permission.of(permissions(false)),yCollab(text,awareness,{undoManager:manager}),keymap.of(defaultKeymap),EditorView.lineWrapping,
      EditorView.contentAttributes.of({'aria-label':'Document content'})
    ]})
    actions.current={undo:()=>manager.undo(),redo:()=>manager.redo(),text:()=>text.toString(),
      selection:()=>{
        const {from,to}=view.state.selection.main
        if(from===to)return null
        const anchor=(index:number,assoc:number)=>encode(Y.encodeRelativePosition(Y.createRelativePositionFromTypeIndex(text,index,assoc)))
        return {start:anchor(from,0),end:anchor(to,-1),quote:text.toString().slice(from,to)}
      },
      locate:(t,jump)=>{
        const index=(s:string)=>Y.createAbsolutePositionFromRelativePosition(Y.decodeRelativePosition(decode(s)),doc)
        const from=index(t.start),to=index(t.end)
        if(from?.type!==text || to?.type!==text || from.index>=to.index)return false
        if(jump){view.dispatch({selection:{anchor:from.index,head:to.index},scrollIntoView:true});view.focus()}
        return true
      }
    }
    text.observe(()=>refreshAnchors(v=>v+1))
    let ws: WebSocket, ready=false, stopped=false, writable=false, dirty=false, seq=0, clock=0
    let retry:number, cursorTimer:number|undefined
    const remote = Symbol('remote')
    const recoveryKey='folio-draft:'+name+':'+id
    function recovery() {
      try {sessionStorage.setItem(recoveryKey,text.toString())} catch { /* Export stays available while this tab is open. */ }
    }
    function access(value:string) {
      writable = value==='owner' || value==='editor'
      setRole(value)
      view.dispatch({effects:permission.reconfigure(permissions(writable))})
      if (!writable && dirty) { recovery(); setStatus('Local recovery draft saved in this tab') }
    }
    function emit(update:Uint8Array) {
      setStatus('Syncing')
      ws.send(JSON.stringify({type:'update',update:encode(update),seq:++seq}))
    }
    doc.on('update',(update:Uint8Array,origin:unknown)=>{
      if (origin===remote) return
      dirty=true
      recovery()
      if (ready && writable && ws.readyState===WebSocket.OPEN) emit(update)
    })
    awareness.on('change',(_:unknown,origin:unknown)=>{
      if (origin!== 'local' || cursorTimer!==undefined) return
      cursorTimer=window.setTimeout(()=>{
        cursorTimer=undefined
        if(ready && ws.readyState===WebSocket.OPEN) ws.send(JSON.stringify({type:'cursor',cursor:awareness.getLocalState()?.cursor ?? null}))
      },75)
    })
    function connect() {
      ws=new WebSocket((location.protocol==='https:'?'wss://':'ws://')+location.host+'/api/editor/'+id)
      ws.onopen=()=>ws.send(JSON.stringify({type:'hello',client:doc.clientID,marker:marker.current,vector:encode(Y.encodeStateVector(doc))}))
      ws.onmessage=e=>{
        const m=JSON.parse(e.data)
        if(m.type==='reset' || m.type==='restored') {
          if(dirty) sessionStorage.setItem(recoveryKey+':restore:'+Date.now(),text.toString())
          dirty=false
          sessionStorage.removeItem(recoveryKey)
          marker.current=m.marker ?? null
          ready=false;stopped=true;access('');setStatus('Loading restored version…')
          setReplica(v=>v+1)
          return
        }
        if(m.type==='versions') refreshHistory(v=>v+1)
        if (m.type==='sync') {
          Y.applyUpdate(doc,decode(m.update),remote)
          refreshHistory(v=>v+1);refreshDiscussions(v=>v+1)
          access(m.role); ready=true
          if (dirty && writable) emit(Y.encodeStateAsUpdate(doc,decode(m.vector)))
          else if (!dirty) setStatus('Saved')
        } else if (m.type==='update') Y.applyUpdate(doc,decode(m.update),remote)
        else if (m.type==='ack' && m.seq===seq) {
          dirty=false; sessionStorage.removeItem(recoveryKey); setStatus('Saved')
        } else if (m.type==='role' || m.type==='denied') access(m.role || 'viewer')
        else if (m.type==='discussions') refreshDiscussions(v=>v+1)
        else if (m.type==='presence') {
          const peers:Presence[]=m.peers
          setNames([...new Set(peers.map(p=>p.name))])
          const others=peers.filter(p=>p.client!==doc.clientID)
          removeAwarenessStates(awareness,[...awareness.getStates().keys()].filter(k=>k!==doc.clientID && !others.some(p=>p.client===k)),remote)
          const writer=enc.createEncoder()
          enc.writeVarUint(writer,others.length)
          clock++
          for (const p of others) {
            enc.writeVarUint(writer,p.client);enc.writeVarUint(writer,clock)
            enc.writeVarString(writer,JSON.stringify({user:{name:p.name,color:p.color},cursor:p.cursor}))
          }
          applyAwarenessUpdate(awareness,enc.toUint8Array(writer),remote)
        }
      }
      ws.onclose=e=>{
        if (stopped) return
        ready=false
        if ([4001,4003,1008].includes(e.code)) {access('');setStatus(dirty?'Access ended · local draft retained':'Access ended');return}
        setStatus('Offline'); retry=window.setTimeout(connect,1000)
      }
    }
    connect()
    return ()=>{ stopped=true;clearTimeout(retry);clearTimeout(cursorTimer);ws.onmessage=null;ws.close()
      view.destroy();manager.destroy();awareness.destroy();doc.destroy() }
  },[id,name,replica])
  return <section><p aria-live="polite">{role} · {status}</p>
    {names.length>0 && <p>Online: {names.join(', ')}</p>}
    <div className="editor" ref={host}/>
    <div className="actions">{['owner','editor'].includes(role) && <>
      <button className="quiet" onClick={()=>actions.current?.undo()}>Undo</button>
      <button className="quiet" onClick={()=>actions.current?.redo()}>Redo</button></>}
      <button className="quiet" onClick={()=>{
        const url=URL.createObjectURL(new Blob([actions.current?.text() ?? ''],{type:'text/markdown'}))
        const a=document.createElement('a');a.href=url;a.download=title+'.md';a.click();setTimeout(()=>URL.revokeObjectURL(url),1000)
      }}>Export Markdown</button></div>
    {role && <History id={id} role={role} revision={historyRevision} saved={status==='Saved'}/>}
    {role && <Discussions id={id} role={role} revision={discussionRevision} selection={()=>actions.current?.selection() ?? null} locate={(t,jump)=>actions.current?.locate(t,jump) ?? false}/>}
  </section>
}
