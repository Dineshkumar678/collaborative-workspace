import { type ReactNode, useEffect, useRef, useState } from 'react'
import { EditorState, Compartment } from '@codemirror/state'
import { EditorView, keymap } from '@codemirror/view'
import { defaultKeymap } from '@codemirror/commands'
import { acknowledge, isolate, readReplica, record } from './offline'
import {SyncBanner,type RecoveryDraft} from './SyncBanner'
import {offlineMarks} from './offlineMarks'
import { Participants,type Participant } from './Participants'
import { Sharing } from './Sharing'
import { useVersionHistory } from './History'
import { commentWidget,showComposer } from './commentWidget'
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

interface EditorProps {
  id:string
  title:string
  name:string
  updatedAt:string
  titleControl:ReactNode
  sidebar:ReactNode
  drafts:RecoveryDraft[]
  feedback:ReactNode
}
type Panel='comments'|'history'|'share'|'documents'

function savedTime(timestamp:number,now:number) {
  const seconds=Math.max(0,Math.floor((now-timestamp)/1000))
  if(seconds<5)return 'just now'
  const format=new Intl.RelativeTimeFormat('en',{numeric:'auto'})
  if(seconds<60)return format.format(-seconds,'second')
  if(seconds<3600)return format.format(-Math.floor(seconds/60),'minute')
  if(seconds<86400)return format.format(-Math.floor(seconds/3600),'hour')
  return format.format(-Math.floor(seconds/86400),'day')
}

function UndoIcon(){
  return <svg width="20" height="20" viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
    <path d="M9 4 3 10l6 6M3 10h12a6 6 0 0 1 6 6v4"/>
  </svg>
}

function markdownFilename(title:string){
  const base=title.replace(/[\\/:*?"<>|]/g,'-').replace(/\.md$/i,'').trim() || 'Document'
  // Keep the suffix even when the title contains multi-byte characters.
  const encoder=new TextEncoder()
  let name=''
  let bytes=0
  for(const char of base){
    bytes+=encoder.encode(char).length
    if(bytes>240)break
    name+=char
  }
  return name+'.md'
}

function UndoExample(){
  return <div className="undo-example" role="tooltip" id="undo-example">
    <div><b>Before</b>
      <span>Alex adds a line</span><span className="peer-line">Priya adds a line</span><span>Alex adds another</span>
    </div>
    <strong>Alex: Undo <span aria-hidden="true">→</span></strong>
    <div><b>After</b>
      <span>Alex adds a line</span><span className="peer-line">Priya adds a line</span>
      <p>Only Alex’s last edit is gone.</p>
    </div>
  </div>
}

// Only smooth the badge. Sending edits and enabling version saves use the real sync state.
function SaveBadge({status,role,editable,pending}:{status:string,role:string,editable:boolean,pending:number}){
  const [typing,setTyping]=useState(false)
  useEffect(()=>{
    if(status==='Saved'){
      const timer=setTimeout(()=>setTyping(false),600)
      return ()=>clearTimeout(timer)
    }
    setTyping(status==='Syncing')
  },[status])
  const label=status==='Saved' && typing ? 'Syncing' : status
  if(!editable && role && label==='Saved')return <div className="role-pill" data-status={label}>{role}</div>
  return <div className="save-state" data-status={label} aria-live="polite">
    <span className="sr-label">{role} · </span>{label}{label==='Offline' && editable && ' · '+pending+' pending'}
  </div>
}

export function Editor({id,title,name,updatedAt,titleControl,sidebar,feedback,drafts}:EditorProps) {
  const [panel,setPanel]=useState<Panel>()
  const [count,setCount]=useState(0)
  const [lastSaved,setLastSaved]=useState(()=>Date.parse(updatedAt))
  const [now,setNow]=useState(Date.now)
  const [showExample,setShowExample]=useState(false)
  const [canUndo,setCanUndo]=useState(false)
  const [canRedo,setCanRedo]=useState(false)
  const [hint,setHint]=useState<{left:number,top:number,passage:Selection}>()
  function toggle(next:Panel){
    setHint(undefined)
    setSelectedPassage(null)
    setPanel(old=>old===next?undefined:next)
  }
  useEffect(()=>{
    const tick=setInterval(()=>setNow(Date.now()),5000)
    const escape=(e:KeyboardEvent)=>{if(e.key==='Escape'){setHint(undefined);setSelectedPassage(null);setPanel(undefined);setShowExample(false)}}
    window.addEventListener('keydown',escape)
    return ()=>{clearInterval(tick);window.removeEventListener('keydown',escape)}
  },[])
  useEffect(()=>setLastSaved(t=>Math.max(t,Date.parse(updatedAt))),[updatedAt])
  const host = useRef<HTMLDivElement>(null)
  const actions = useRef<{undo:()=>void,redo:()=>void,text:()=>string,compose:(selection:Selection|null,element:HTMLElement)=>void,selection:()=>Selection|null,locate:(t:Selection,jump?:boolean)=>boolean} | undefined>(undefined)
  const [status,setStatus] = useState('Connecting…')
  const [role,setRole] = useState('')
  const marker=useRef<string|null>(null)
  const [replica,setReplica]=useState(0)
  const [historyRevision,refreshHistory]=useState(0)
  const [discussionRevision,refreshDiscussions]=useState(0)
  const [,refreshAnchors]=useState(0)
  const [composer]=useState(()=>document.createElement('div'))
  const [selectedPassage,setSelectedPassage]=useState<Selection|null>(null)
  const [storageError,setStorageError]=useState(false)
  const [rejected,setRejected]=useState(false)
  const [pendingCount,setPendingCount]=useState(0)
  const [people,setPeople] = useState<Participant[]>([])
  useEffect(()=>{
    const doc = new Y.Doc()
    const text = doc.getText('body')
    const awareness = new Awareness(doc)
    // Only CodeMirror's local binding registers as a tracked edit origin.
    const manager = new Y.UndoManager(text,{captureTimeout:1000,trackedOrigins:new Set()})
    function updateUndo(){
      setCanUndo(manager.canUndo())
      setCanRedo(manager.canRedo())
    }
    updateUndo()
    manager.on('stack-item-added',updateUndo)
    manager.on('stack-item-popped',updateUndo)
    const permission = new Compartment()
    const localMarks=new Compartment()
    const permissions = (write:boolean) => [
      EditorState.readOnly.of(!write),EditorView.editable.of(write),
      // Some keyboards report lowercase z with Shift held. Handle it before
      // CodeMirror can match the plain undo binding.
      write ? EditorView.domEventHandlers({
        keydown(event,editor){
          if(event.target!==editor.contentDOM || event.isComposing || event.altKey ||
             !(event.ctrlKey || event.metaKey) || event.key.toLowerCase()!=='z')return false
          if(event.shiftKey)manager.redo()
          else manager.undo()
          return true
        }
      }) : [],
      keymap.of(write ? yUndoManagerKeymap : [])
    ]
    // Delay the floating button until the user finishes dragging.
    let dragging=false
    let selectionPending=false
    let frame=0
    function publishSelection(){
      cancelAnimationFrame(frame)
      setHint(undefined)
      setSelectedPassage(null)
      frame=requestAnimationFrame(()=>{
        if(!roleName || roleName==='viewer')return
        const passage=actions.current?.selection()
        if(!passage)return
        const cursor=view.coordsAtPos(view.state.selection.main.head)
        const page=host.current?.closest('.writing-page')?.getBoundingClientRect()
        if(!cursor || !page || cursor.bottom<page.top || cursor.top>page.bottom)return
        const left=Math.max(page.left+4,Math.min(cursor.left+6,page.right-44))
        const top=cursor.top-page.top>=46 ? cursor.top-44 : Math.min(cursor.bottom+5,page.bottom-42)
        setHint({left,top,passage})
      })
    }
    function hideHint(){
      cancelAnimationFrame(frame)
      setHint(undefined)
    }
    function endDrag(){
      dragging=false
      if(selectionPending)publishSelection()
      selectionPending=false
    }
    const view = new EditorView({parent:host.current!,extensions:[
      localMarks.of([]),commentWidget,permission.of(permissions(false)),yCollab(text,awareness,{undoManager:manager}),keymap.of(defaultKeymap),EditorView.lineWrapping,
      EditorView.contentAttributes.of({'aria-label':'Document content',tabindex:'0'}),
      EditorView.domEventObservers({mousedown:event=>{if(event.button===0)dragging=true}}),
      EditorView.updateListener.of(update=>{
        if(update.docChanged)hideHint()
        if(update.docChanged && update.transactions.some(tr=>tr.isUserEvent('input')||tr.isUserEvent('delete')))setSelectedPassage(null)
        if(!composer.contains(document.activeElement) && update.selectionSet && update.transactions.some(tr=>tr.isUserEvent('select'))){
          if(dragging)selectionPending=true
          else publishSelection()
        }
      })
    ]})
    window.addEventListener('scroll',hideHint,true)
    window.addEventListener('resize',hideHint)
    window.addEventListener('mouseup',endDrag)
    window.addEventListener('blur',endDrag)
    // Yjs positions the name at the caret, even at the end of a line.
    const fitNames=()=>{
      const edge=view.dom.getBoundingClientRect().right
      for(const label of view.dom.querySelectorAll<HTMLElement>('.cm-ySelectionInfo')){
        const x=label.parentElement!.getBoundingClientRect().left
        label.style.left=Math.min(-1,edge-x-label.offsetWidth-2)+'px'
      }
    }
    const cursorChanges=new MutationObserver(fitNames)
    cursorChanges.observe(view.contentDOM,{childList:true,subtree:true,characterData:true})
    const resize=new ResizeObserver(fitNames)
    resize.observe(view.dom)
    function range(t:Selection){
      const index=(s:string)=>Y.createAbsolutePositionFromRelativePosition(Y.decodeRelativePosition(decode(s)),doc)
      const from=index(t.start),to=index(t.end)
      if(from?.type!==text || to?.type!==text || from.index>=to.index)return null
      return {from:from.index,to:to.index}
    }
    actions.current={undo:()=>{manager.undo();view.focus()},redo:()=>{manager.redo();view.focus()},text:()=>text.toString(),
      selection:()=>{
        const {from,to}=view.state.selection.main
        if(from===to)return null
        const anchor=(index:number,assoc:number)=>encode(Y.encodeRelativePosition(Y.createRelativePositionFromTypeIndex(text,index,assoc)))
        return {start:anchor(from,0),end:anchor(to,-1),quote:text.toString().slice(from,to)}
      },
      compose:(selection,element)=>{
        const span=selection && range(selection)
        view.dispatch({effects:showComposer.of(span ? {...span,element} : null)})
      },
      locate:(t,jump)=>{
        const span=range(t)
        if(!span)return false
        if(jump){view.dispatch({selection:{anchor:span.from,head:span.to},scrollIntoView:true});view.focus()}
        return true
      }
    }
    const remote = Symbol('remote')
    text.observe((_,transaction)=>{
      // Separate two local typing bursts if a collaborator edited between them.
      if(transaction.origin===remote)manager.stopCapturing()
      refreshAnchors(v=>v+1)
    })
    let ws: WebSocket, ready=false, stopped=false, writable=false, dirty=false, seq=0, clock=0
    let retry:number, cursorTimer:number|undefined
    const outstanding=new Set<string>()
    let sent=new Set<string>()
    let roleName=''
    function failed(){if(!stopped)setStorageError(true)}
    function persist(update:Uint8Array,token?:string){
      return record(name,id,marker.current,roleName,update,token).catch(error=>{failed();throw error})
    }
    function access(value:string) {
      roleName=value
      if(value!=='owner')setPanel(previous=>previous==='share'?undefined:previous)
      writable = value==='owner' || value==='editor'
      setRole(value)
      if(writable)setRejected(false)
      if(!value || value==='viewer'){hideHint();setSelectedPassage(null)}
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
    function disconnected(){
      setStatus('Offline')
      setPeople(previous=>previous.filter(p=>p.name===name))
      if(!view.state.field(offlineMarks,false))view.dispatch({effects:localMarks.reconfigure(offlineMarks)})
      retry=window.setTimeout(connect,1000)
    }
    function connect() {
      if(stopped)return
      if(!navigator.onLine){disconnected();return}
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
          view.dispatch({effects:localMarks.reconfigure([])})
          access(m.role)
          const update=decode(m.update)
          Y.applyUpdate(doc,update,remote)
          void persist(update).catch(()=>{})
          refreshHistory(v=>v+1);refreshDiscussions(v=>v+1)
          ready=true
          if (dirty && writable) emit(Y.encodeStateAsUpdate(doc,decode(m.vector)))
          else if (!dirty) setStatus('Saved')
        } else if (m.type==='update') {
          setLastSaved(Date.now())
          const update=decode(m.update)
          Y.applyUpdate(doc,update,remote)
          void persist(update).catch(()=>{})
        }
        else if (m.type==='ack' && m.seq===seq) {
          setLastSaved(Date.now())
          const delivered=sent
          for(const token of delivered)outstanding.delete(token)
          dirty=outstanding.size>0
          void acknowledge(name,id,marker.current,delivered).then(()=>{
            if(!stopped){setPendingCount(outstanding.size);if(ready && !dirty)setStatus('Saved')}
          }).catch(failed)
        } else if (m.type==='role' || m.type==='denied') {
          if(m.type==='denied' && m.status===403)setRejected(true)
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
        ready=false
        if ([4001,4003,1008].includes(e.code)) {
          setPeople([]);access('');setStatus('Access ended')
          if(e.code===4003)void isolate(name,id,marker.current).catch(failed)
          return
        }
        disconnected()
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
      cancelAnimationFrame(frame)
      window.removeEventListener('scroll',hideHint,true)
      window.removeEventListener('resize',hideHint)
      window.removeEventListener('mouseup',endDrag)
      window.removeEventListener('blur',endDrag)
      cursorChanges.disconnect();resize.disconnect()
      view.destroy();manager.destroy();awareness.destroy();doc.destroy() }
  },[id,name,replica])
  const composing=panel==='comments' && role!=='viewer' && selectedPassage
  useEffect(()=>{
    actions.current?.compose(composing || null,composer)
    if(!composing)return
    const frame=requestAnimationFrame(()=>{
      composer.scrollIntoView({block:'nearest'})
      composer.querySelector('textarea')?.focus({preventScroll:true})
    })
    return ()=>cancelAnimationFrame(frame)
  },[composer,composing,replica])
  const editable=role==='editor'||role==='owner'
  const history=useVersionHistory({id,role,open:panel==='history' && !!role,revision:historyRevision,
    saved:status==='Saved',close:()=>setPanel(undefined)})
  const reviewing=!!history.preview || history.loading
  function download(){
    if(!actions.current)return
    const url=URL.createObjectURL(new Blob([history.preview?.text ?? actions.current.text()],{type:'text/markdown;charset=utf-8'}))
    const link=document.createElement('a')
    link.href=url
    link.download=markdownFilename(title)
    link.click()
    setTimeout(()=>URL.revokeObjectURL(url),1000)
  }
  return <div className="writing-room">
    <div className="editing-bar">
      <button className="drawer-toggle" aria-label="Show documents" aria-expanded={panel==='documents'} onClick={()=>toggle('documents')}>☰</button>
      <div className="editing-title" title={title}>{titleControl}</div>
      {history.restore}
      <Participants people={people}/>
      <SaveBadge pending={pendingCount} role={role} status={status} editable={editable}/>
      <div className="editing-tools">
        {editable && !reviewing && <>
          <button aria-label="Undo" title="Undo (Ctrl or Cmd + Z)" aria-keyshortcuts="Control+Z Meta+Z" aria-description="Undo your last edit (Ctrl or Cmd + Z)"
            disabled={!canUndo} onMouseEnter={()=>setShowExample(true)} onMouseLeave={()=>setShowExample(false)}
            onFocus={e=>setShowExample(e.currentTarget.matches(':focus-visible'))} onBlur={()=>setShowExample(false)}
            onClick={()=>{setShowExample(false);actions.current?.undo()}}><UndoIcon/></button>
          <button aria-label="Redo" aria-keyshortcuts="Control+Shift+Z Meta+Shift+Z" title="Redo (Ctrl or Cmd + Shift + Z)"
            disabled={!canRedo} onClick={()=>actions.current?.redo()}><UndoIcon/></button>
        </>}
        <button aria-expanded={panel==='comments'} onClick={()=>toggle('comments')}>Comments {count}</button>
        <button aria-label="Export Markdown" title="Download current text as Markdown" disabled={!role || history.loading} onClick={download}>Export</button>
        <button aria-label="Version history" aria-expanded={panel==='history'} onClick={()=>toggle('history')}>History</button>
        {role==='owner' && <button className="share-action" aria-expanded={panel==='share'} onClick={()=>toggle('share')}>Share</button>}
      </div>
    </div>
    <SyncBanner offline={status==='Offline' && !storageError && editable} drafts={drafts}/>
    {role==='viewer' && <div className="viewer-banner">You have view access. Ask the owner for edit or comment access.</div>}
    <div className="room-body">
      <nav className="doc-nav" aria-label="Document list" data-open={panel==='documents'} onClick={event=>{
        if((event.target as Element).closest('.sidebar-title, .create-document, .all-documents'))setPanel(undefined)
      }}>{sidebar}</nav>
      {reviewing && <div className="writing-page version-page" key={history.preview?.id}>
        <div role="status" className="preview-status">{history.loading?'Loading preview…':'Previewing v'+history.number+' · read-only'}</div>
        <h1>{title}</h1>
        {history.preview && <pre>{history.preview.text}</pre>}
      </div>}
      <div className="writing-page" hidden={reviewing}>
        {feedback}
        {storageError && <p role="alert">Local storage unavailable. Export Markdown to keep a copy.</p>}
        <h1>{title}</h1>
        <div className="editor" ref={host}/>
        {hint && role && role!=='viewer' && <button className="add-comment" aria-label="Add comment" title="Add comment"
          style={{left:hint.left,top:hint.top}} onMouseDown={event=>event.preventDefault()}
          onClick={()=>{
            setSelectedPassage(hint.passage)
            setHint(undefined)
            setPanel('comments')
          }}>
          <svg width="21" height="21" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
            <path d="M5 3h14a2 2 0 0 1 2 2v11a2 2 0 0 1-2 2H9l-6 4V5a2 2 0 0 1 2-2Z M8 10.5h8M12 6.5v8"/>
          </svg>
        </button>}
        {rejected && <div className="edit-rejected" role="alert">403 · Edit rejected by the server</div>}
        {editable && canUndo && showExample && <UndoExample/>}
      </div>
      {role && <aside hidden={panel!=='comments'} className="room-panel" data-panel={panel}>
        <button className="quiet close-panel" aria-label="Close panel" onClick={()=>setPanel(undefined)}>×</button>
        <Discussions composer={composer} id={id} role={role} revision={discussionRevision} onCount={setCount} selection={selectedPassage} dismiss={()=>setSelectedPassage(null)} locate={(t,jump)=>actions.current?.locate(t,jump) ?? false}/>
      </aside>}
      {history.sidebar}
    </div>
    {role==='owner' && <Sharing id={id} title={title} open={panel==='share'} close={()=>setPanel(undefined)}/>}
    <footer>
      {editable && status==='Offline' ? <div className="sync-stages" aria-label="Sync stages">
        <span>Offline</span> → <span>Syncing</span> → <span>Saved</span>
      </div> : <span>Online: {people.map(p=>p.name).join(', ') || '–'}</span>}
      <time dateTime={new Date(lastSaved).toISOString()}>Last saved {savedTime(lastSaved,now)}</time>
    </footer>
  </div>
}
