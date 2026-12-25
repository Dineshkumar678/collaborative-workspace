import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { execFileSync } from 'node:child_process'
import { once } from 'node:events'
import WebSocket from 'ws'
import * as Y from 'yjs'

// Private Cloud Run verification obtains IAM credentials only for the agreed host.
const base = process.env.BASE_URL || 'http://127.0.0.1:8080'
const headers = {'Content-Type':'application/json','X-Workspace':'1'}
if (process.env.PRIVATE_RUN === '1') {
  assert.equal(base,'https://folio-inrn7rz6ya-el.a.run.app')
  assert.ok([401,403].includes((await fetch(base+'/api/health')).status))
  headers['X-Serverless-Authorization'] = 'Bearer '+execFileSync('gcloud',['auth','print-identity-token'],{encoding:'utf8'}).trim()
}
const cookies=[], sockets=[]
let id,owner
const api=(path,method,cookie,body)=>fetch(base+'/api/'+path,{method,headers:{...headers,cookie:cookie || ''},body:body && JSON.stringify(body),redirect:'error',signal:AbortSignal.timeout(30000)})
async function login() {
  const r=await api('session','POST','',{displayName:'Check-'+randomUUID().slice(0,12)})
  assert.equal(r.status,200)
  const cookie=r.headers.get('set-cookie').split(';')[0]
  cookies.push(cookie)
  return cookie
}
async function open(cookie,doc,marker=null) {
  const ws=new WebSocket(base.replace(/^http/,'ws')+'/api/editor/'+id,{headers:{...headers,Origin:base,Cookie:cookie},handshakeTimeout:20000})
  sockets.push(ws)
  const queue=[]
  ws.on('message',data=>queue.push(JSON.parse(data)))
  const next=async type=>{
    const start=Date.now()
    while(Date.now()-start<15000) {
      const i=queue.findIndex(m=>m.type===type)
      if(i>=0) return queue.splice(i,1)[0]
      await new Promise(r=>setTimeout(r,25))
    }
    throw Error('Timed out waiting for '+type)
  }
  await once(ws,'open')
  const send=m=>ws.send(JSON.stringify(m))
  send({type:'hello',marker,client:doc.clientID,vector:Buffer.from(Y.encodeStateVector(doc)).toString('base64')})
  const sync=await next('sync')
  Y.applyUpdate(doc,Buffer.from(sync.update,'base64'))
  return {next,send,ws,role:sync.role}
}
try {
  owner=await login()
  const guest=await login()
  const created=await api('documents','POST',owner,{})
  assert.equal(created.status,201)
  id=(await created.json()).id
  const path='documents/'+id+'/links'
  assert.equal((await api(path,'POST',guest,{role:'editor'})).status,403)
  const links=[]
  for(const role of ['viewer','editor']) {
    const r=await api(path,'POST',owner,{role})
    assert.equal(r.status,201)
    const link=await r.json()
    links.push(link.id)
    for(let i=0;i<2;i++) assert.equal((await api('invitations/join','POST',guest,{token:link.token})).status,200)
  }
  const mine=new Y.Doc(), theirs=new Y.Doc()
  const a=await open(owner,mine), b=await open(guest,theirs)
  assert.equal(b.role,'editor')
  // Both clients type before either receives the other's update.
  for(const [doc,client,letter] of [[mine,a,'A'],[theirs,b,'B']]) {
    doc.getText('body').insert(0,letter)
    client.send({type:'update',seq:1,update:Buffer.from(Y.encodeStateAsUpdate(doc)).toString('base64')})
  }
  for(const [doc,client] of [[mine,a],[theirs,b]]) {
    await client.next('ack')
    Y.applyUpdate(doc,Buffer.from((await client.next('update')).update,'base64'))
  }
  assert.equal(mine.getText('body').toString(),theirs.getText('body').toString())
  assert.equal(mine.getText('body').length,2)
  const threads='documents/'+id+'/threads'
  const anchor=(n,assoc)=>Buffer.from(Y.encodeRelativePosition(Y.createRelativePositionFromTypeIndex(mine.getText('body'),n,assoc))).toString('base64')
  const selection={start:anchor(0,0),end:anchor(2,-1),quote:mine.getText('body').toString(),body:'Opening message'}
  const commenter=await login()
  const invited=await (await api(path,'POST',owner,{role:'commenter'})).json()
  assert.equal((await api('invitations/join','POST',commenter,{token:invited.token})).status,200)
  const discussion=await api(threads,'POST',commenter,selection)
  assert.equal(discussion.status,201)
  const thread=(await discussion.json()).id
  await a.next('discussions')
  assert.equal((await api(threads+'/'+thread+'/replies','POST',owner,{body:'  Confirmed  '})).status,201)
  const rows=await (await api(threads,'GET',guest)).json()
  assert.deepEqual(rows[0].messages.map(m=>m.body),['Opening message','Confirmed'])
  const other=await (await api(threads,'POST',owner,selection)).json()
  assert.equal((await api(threads+'/'+other.id+'/resolve','POST',commenter,{})).status,403)
  assert.equal((await api(threads+'/'+thread+'/resolve','POST',commenter,{})).status,200)
  assert.equal((await api(threads+'/'+thread+'/replies','POST',owner,{body:'Closed'})).status,409)
  assert.equal((await api(path+'/'+links[1],'DELETE',owner)).status,204)
  assert.equal((await b.next('role')).role,'viewer')
  assert.equal((await api(threads,'POST',guest,selection)).status,403)
  theirs.getText('body').insert(0,'forbidden')
  b.send({type:'update',seq:2,update:Buffer.from(Y.encodeStateAsUpdate(theirs)).toString('base64')})
  const denied=await b.next('denied')
  assert.equal(denied.role,'viewer')
  assert.equal(denied.status,403)
  const closed=once(b.ws,'close')
  assert.equal((await api(path+'/'+links[0],'DELETE',owner)).status,204)
  assert.equal((await closed)[0],4003)
  const left=once(a.ws,'close');a.ws.close();await left
  const fresh=new Y.Doc()
  await open(owner,fresh)
  assert.equal(fresh.getText('body').toString(),mine.getText('body').toString())
  const history='documents/'+id+'/versions'
  assert.equal((await api(history,'POST',commenter,{label:'Denied'})).status,403)
  const version=await api(history,'POST',owner,{label:'Reviewed'})
  assert.equal(version.status,201)
  const vid=(await version.json()).id
  const before=await (await api(history+'/'+vid,'GET',commenter)).json()
  assert.equal(before.text,mine.getText('body').toString())
  const current=await open(owner,new Y.Doc())
  const event=current.next('restored')
  const restore=await api(history+'/'+vid+'/restore','POST',owner,{})
  assert.equal(restore.status,201)
  const marker=(await restore.json()).id
  assert.equal((await event).marker,marker)
  const stale=new WebSocket(base.replace(/^http/,'ws')+'/api/editor/'+id,{headers:{...headers,Origin:base,Cookie:owner}})
  sockets.push(stale)
  await once(stale,'open')
  const reset=once(stale,'message')
  stale.send(JSON.stringify({type:'hello',marker:null,client:42,vector:'AA=='}))
  const [frame]=await reset
  assert.deepEqual(JSON.parse(frame.toString()),{type:'reset',marker})
  const reopened=new Y.Doc()
  await open(owner,reopened,marker)
  assert.equal(reopened.getText('body').toString(),before.text)
  console.log('Passed anchored comments, role enforcement, labelled history, preview, restore and stale reconnect.')
  console.log('Passed role fallback, server rejection, last-grant revocation, concurrent convergence and persisted reopen.')
} finally {
  for(const ws of sockets) ws.terminate()
  if(id) assert.equal((await api('documents/'+id,'DELETE',owner)).status,204)
  for(const cookie of cookies) await api('sign-out','POST',cookie)
}
