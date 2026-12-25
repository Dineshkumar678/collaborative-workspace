import { useEffect, useRef, useState } from 'react'
import { EditorState, Compartment } from '@codemirror/state'
import { EditorView, keymap } from '@codemirror/view'
import { defaultKeymap } from '@codemirror/commands'
import { acknowledge, isolate, readReplica, record } from './offline'
import { Participants,type Participant } from './Participants'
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
  const [selectedPassage,setSelectedPassage]=useState<Selection|null>(null)
  const [storageError,setStorageError]=useState(false)
  const [pendingCount,setPendingCount]=useState(0)
  const [people,setPeople] = useState<Participant[]>([])
  useEffect(()=>{
    const doc = new Y.Doc()
    const text = doc.getText('body')
    const awareness = new Awareness(doc)
    const manager = new Y.UndoManager(text,{captureTimeout:1000})
    const permission = new Compartment()
    const permissions = (write:boolean) => [EditorState.readOnly.of(!write),EditorView.editable.of(write), keymap.of(write ? yUndoManagerKeymap : [])]
    const view = new EditorView({parent:host.current!,extensions:[
      permission.of(permissions(false)),yCollab(text,awareness,{undoManager:manager}),keymap.of(defaultKeymap),EditorView.lineWrapping,
      EditorView.contentAttributes.of({'aria-label':'Document content',tabindex:'0'}),
      EditorView.updateListener.of(update=>{
        if(update.selectionSet && update.transactions.some(tr=>tr.isUserEvent('select')))
          setSelectedPassage(actions.current?.selection() ?? null)
      })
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
    const outstanding=new Set<string>()
    let sent=new Set<string>()
    let roleName=''
    function failed(){if(!stopped)setStorageError(true)}
    function persist(update:Uint8Array,token?:string){
      return record(name,id,marker.current,roleName,update,token).catch(error=>{failed();throw error})
    }
    function access(value:string) {
      roleName=value
      writable = value==='owner' || value==='editor'
      setRole(value)
      if(!value || value==='viewer')setSelectedPassage(null)
      view.dispatch({effects:permission.reconfigure(permissions(writable))})
    }
    function restart(next:string|null){
      if(stopped)return
      ready=false;stopped=true;access('');ws?.close()
      void isolate(name,id,marker.current,next).then(()=>{
        marker.current=next;setPendingCount(0);setStatus('Reconnecting…');setReplica(v=>v+1)
      }).catch(()=>{setStorageError(true);setStatus('Recovery storage unavailable')})
    }
    function emit(update:Uint8Array) {
      setStatus('Syncing')
      sent=new Set(outstanding)
      ws.send(JSON.stringify({type:'update',update:encode(update),seq:++seq}))
    }
    doc.on('update',(update:Uint8Array,origin:unknown)=>{
      if (origin===remote || stopped) return
      const token=crypto.randomUUID()
      outstanding.add(token)
      dirty=true
      void persist(update,token).then(()=>{
        if(stopped)return
        setPendingCount(outstanding.size)
        if(!ready)setStatus('Offline')
      }).catch(()=>{})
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
      if(stopped)return
      if(!navigator.onLine){setStatus('Offline');retry=window.setTimeout(connect,1000);return}
      ws=new WebSocket((location.protocol==='https:'?'wss://':'ws://')+location.host+'/api/editor/'+id)
      ws.onopen=()=>ws.send(JSON.stringify({type:'hello',client:doc.clientID,account:name,marker:marker.current,vector:encode(Y.encodeStateVector(doc))}))
      ws.onmessage=e=>{
        const m=JSON.parse(e.data)
        if(m.type==='reset' || m.type==='restored') {
          restart(m.marker ?? null)
          return
        }
        if(m.type==='versions') refreshHistory(v=>v+1)
        if (m.type==='sync') {
          if(dirty && !['editor','owner'].includes(m.role)){restart(marker.current);return}
          access(m.role)
          const update=decode(m.update)
          Y.applyUpdate(doc,update,remote)
          void persist(update).catch(()=>{})
          refreshHistory(v=>v+1);refreshDiscussions(v=>v+1)
          ready=true
          if (dirty && writable) emit(Y.encodeStateAsUpdate(doc,decode(m.vector)))
          else if (!dirty) setStatus('Saved')
        } else if (m.type==='update') {
          const update=decode(m.update)
          Y.applyUpdate(doc,update,remote)
          void persist(update).catch(()=>{})
        }
        else if (m.type==='ack' && m.seq===seq) {
          const delivered=sent
          for(const token of delivered)outstanding.delete(token)
          dirty=outstanding.size>0
          void acknowledge(name,id,marker.current,delivered).then(()=>{
            if(!stopped){setPendingCount(outstanding.size);if(ready && !dirty)setStatus('Saved')}
          }).catch(failed)
        } else if (m.type==='role' || m.type==='denied') {
          if(dirty && !['editor','owner'].includes(m.role)){restart(marker.current);return}
          access(m.role || 'viewer')
          void persist(Y.encodeStateAsUpdate(doc)).catch(()=>{})
        }
        else if (m.type==='discussions') refreshDiscussions(v=>v+1)
        else if (m.type==='presence') {
          const peers:Presence[]=m.peers
          setPeople([...new Map(peers.map(p=>[p.name,{name:p.name,color:p.color}])).values()])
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
        ready=false;setPeople([])
        if ([4001,4003,1008].includes(e.code)) {
          access('');setStatus('Access ended')
          if(e.code===4003)void isolate(name,id,marker.current).catch(failed)
          return
        }
        setStatus('Offline'); retry=window.setTimeout(connect,1000)
      }
    }
    void readReplica(name,id).then(row=>{
      if(stopped)return
      if(row){
        marker.current=row.marker
        Y.applyUpdate(doc,row.state,remote)
        for(const token of row.pending)outstanding.add(token)
        dirty=outstanding.size>0;setPendingCount(outstanding.size)
        access(row.role);setStatus(navigator.onLine?'Connecting…':'Offline')
      }
      connect()
    }).catch(()=>{if(!stopped){failed();setStatus('Local storage unavailable')}})
    function offline(){if(ws && ws.readyState!==WebSocket.CLOSED)ws.close()}
    window.addEventListener('offline',offline)
    return ()=>{ window.removeEventListener('offline',offline); stopped=true;clearTimeout(retry);clearTimeout(cursorTimer);if(ws){ws.onmessage=null;ws.close()}
      view.destroy();manager.destroy();awareness.destroy();doc.destroy() }
  },[id,name,replica])
  return <section><p aria-live="polite">{role} · {status}</p>
    {status==='Offline' && !storageError && (role==='editor'||role==='owner') &&
      <p className="offline-banner" role="status">You’re offline. Keep typing. Your changes stay on this device and sync when you reconnect with editing access.</p>}
    {pendingCount>0 && <p role="status">{pendingCount} pending {pendingCount===1?'change':'changes'} on this device</p>}
    {storageError && <p role="alert">Local storage unavailable. Export Markdown to keep a copy.</p>}
    <Participants people={people}/>
    <div className="editor" ref={host}/>
    <div className="actions">{['owner','editor'].includes(role) && <>
      <button className="quiet" onClick={()=>actions.current?.undo()}>Undo</button>
      <button className="quiet" onClick={()=>actions.current?.redo()}>Redo</button></>}
      <button className="quiet" onClick={()=>{
        const url=URL.createObjectURL(new Blob([actions.current?.text() ?? ''],{type:'text/markdown'}))
        const a=document.createElement('a');a.href=url;a.download=title+'.md';a.click();setTimeout(()=>URL.revokeObjectURL(url),1000)
      }}>Export Markdown</button></div>
    {role && <History id={id} role={role} revision={historyRevision} saved={status==='Saved'}/>}
    {role && <Discussions id={id} role={role} revision={discussionRevision} selection={selectedPassage} dismiss={()=>setSelectedPassage(null)} locate={(t,jump)=>actions.current?.locate(t,jump) ?? false}/>}
  </section>
}
