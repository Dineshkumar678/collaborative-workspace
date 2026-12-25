import assert from 'node:assert/strict'
import {randomUUID} from 'node:crypto'
import {once} from 'node:events'
import {chromium,expect} from '@playwright/test'
import WebSocket from 'ws'

const base=process.env.BASE_URL || 'http://127.0.0.1:8080'
const browser=await chromium.launch(process.env.CHROME?{channel:'chrome'}:{})
const ownerContext=await browser.newContext()
const owner=await ownerContext.newPage()
const guest=await browser.newPage()
const headers={'X-Workspace':'1'}
const suffix=randomUUID().slice(0,8)
const guestName='Guest-'+suffix
const docTitle='Guide '+suffix
let path
async function login(page,name){
  await page.goto(base)
  const r=await page.request.post(base+'/api/session',{headers,data:{displayName:name}})
  assert.equal(r.status(),200)
  await page.reload()
}
// Store the observer time in the receiving browser. Polling from the test runner
// would include its polling interval in the reported latency.
async function observe(page,kind,value){
  await page.evaluate(({kind,value})=>{
    window.guideObserved=0
    const target=document.querySelector('main')
    const observer=new MutationObserver(()=>{
      const text=kind==='typing'?document.querySelector('.cm-content')?.textContent:
        document.querySelector('[aria-label="Online participants"]')?.textContent
      const found=!!text?.includes(value)
      if(found===(kind!=='leave')){
        observer.disconnect()
        requestAnimationFrame(()=>{window.guideObserved=Date.now()})
      }
    })
    observer.observe(target,{childList:true,subtree:true,characterData:true})
  },{kind,value})
}
async function result(label,start,limit){
  await owner.waitForFunction(()=>window.guideObserved>0,{},{timeout:5000})
  const ms=await owner.evaluate(()=>window.guideObserved)-start
  console.log(label+' '+ms+' ms (limit '+limit+' ms)')
  assert.ok(ms>=0 && ms<=limit,label+' exceeded its latency target')
}
async function grant(page,role){
  const r=await owner.request.post(path+'/links',{headers,data:{role}})
  const {token}=await r.json()
  assert.equal((await page.request.post(base+'/api/invitations/join',{headers,data:{token}})).status(),200)
}
try{
  await login(owner,'Owner-'+suffix)
  const created=await (await owner.request.post(base+'/api/documents',{headers})).json()
  path=base+'/api/documents/'+created.id
  assert.equal((await owner.request.patch(path,{headers,data:{title:docTitle}})).status(),200)
  await owner.getByRole('button',{name:docTitle,exact:true}).click()
  await expect(owner.getByText('owner · Saved')).toBeVisible()
  await login(guest,guestName)
  await grant(guest,'editor')
  const open=guest.getByRole('button',{name:docTitle,exact:true})
  await expect(open).toBeVisible()
  await guest.evaluate(()=>{
    const Native=window.WebSocket
    window.WebSocket=class extends Native{
      constructor(url,protocols){
        super(url,protocols)
        if(String(url).includes('/api/editor/'))window.guideJoin=Date.now()
      }
    }
  })
  await observe(owner,'join',guestName)
  await open.click()
  await expect(guest.getByText('editor · Saved')).toBeVisible()
  await result('Editor join → visible avatar',await guest.evaluate(()=>window.guideJoin),2000)
  const editor=guest.getByLabel('Document content')
  const observerText=owner.getByLabel('Document content')
  await editor.click()
  for(const word of ['one','two','three']){
    await observe(owner,'typing',word)
    await guest.evaluate(()=>document.querySelector('.cm-content').addEventListener('beforeinput',()=>{window.guideInput=Date.now()},{once:true}))
    await guest.keyboard.insertText(word+' ')
    await result('Typing → remote text ('+word+')',await guest.evaluate(()=>window.guideInput),1000)
  }
  await expect(observerText).toContainText('one two three')
  const cursor=owner.locator('.cm-ySelectionInfo').filter({hasText:guestName})
  await expect(cursor).toHaveCSS('opacity','1')
  await expect(cursor).toBeInViewport()
  await expect(owner.locator('footer')).toContainText(guestName)
  await editor.press('Home')
  await editor.press('Shift+ArrowRight')
  await expect(guest.getByLabel('Discussion message')).toHaveCount(0)
  await guest.getByRole('button',{name:'Add comment'}).click()
  await expect(guest.getByLabel('Discussion message')).toBeVisible()
  await guest.getByLabel('Discussion message').fill('Comment icon opened the discussion')
  await guest.getByRole('button',{name:'Comment',exact:true}).click()
  await owner.getByRole('button',{name:/Comments/}).click()
  await expect(owner.getByText('Comment icon opened the discussion')).toBeVisible()

  await observe(owner,'leave',guestName)
  const back=guest.getByRole('button',{name:'All documents'})
  await back.evaluate(el=>el.addEventListener('click',()=>{window.guideLeave=Date.now()},{once:true,capture:true}))
  await back.click()
  await result('Leave editor → avatar removed',await guest.evaluate(()=>window.guideLeave),2000)

  // A peer which never answers ping simulates a silent transport loss.
  const cookie=(await guest.context().cookies(base)).map(c=>c.name+'='+c.value).join('; ')
  const silent=new WebSocket(base.replace(/^http/,'ws')+'/api/editor/'+created.id,{headers:{Cookie:cookie,Origin:base},autoPong:false})
  try{
    await once(silent,'open')
    silent.send(JSON.stringify({type:'hello',client:314,marker:null,vector:'AA=='}))
    await expect(owner.getByRole('list',{name:'Online participants'}).getByText(guestName)).toBeVisible()
    await observe(owner,'leave',guestName)
    const lastContact=Date.now()
    silent.pong()
    await result('Last pong → stale avatar removed',lastContact,2000)
  }finally{silent.terminate()}
  await guest.getByRole('button',{name:docTitle,exact:true}).click()
  await expect(guest.getByText('editor · Saved')).toBeVisible()
  await guest.context().setOffline(true)
  await expect(guest.getByText(/You are offline. Keep editing/)).toBeVisible()
  await guest.context().setOffline(false)
  await expect(guest.getByText('editor · Saved')).toBeVisible()
  await expect(guest.getByText(/You are offline. Keep editing/)).toHaveCount(0)

  for(const role of ['commenter','viewer']){
    const reader=await browser.newPage()
    await login(reader,role+'-'+suffix)
    await grant(reader,role)
    await reader.getByRole('button',{name:docTitle,exact:true}).click()
    await expect(reader.locator('.role-pill[data-status=Saved]').filter({hasText:role})).toBeVisible()
    await reader.locator('.cm-line').first().dblclick({position:{x:6,y:7}})
    if(role==='commenter'){
      const composer=reader.getByLabel('Discussion message')
      await expect(composer).toHaveCount(0)
      await reader.getByRole('button',{name:'Add comment'}).click()
      await expect(composer).toBeVisible()
      await composer.fill('Mouse selected passage')
      await reader.getByRole('button',{name:'Comment',exact:true}).click()
      await expect(owner.getByText('Mouse selected passage')).toBeVisible()
    }else{
      await expect(reader.getByLabel('Discussion message')).toHaveCount(0)
      await expect(reader.getByRole('button',{name:'Add comment'})).toHaveCount(0)
    }
    await reader.close()
  }
  // Keep the owner's editor open while a second tab shows the dashboard roster.
  const dashboard=await owner.context().newPage()
  await dashboard.goto(base)
  const roster=owner.getByRole('list',{name:'Online participants'})
  const row=dashboard.getByRole('listitem').filter({has:dashboard.getByRole('button',{name:docTitle,exact:true})})
  const extraSockets=[]
  try{
    for(let i=0;i<6;i++){
      const context=i===0?guest.context():await browser.newContext()
      if(i>0){
        const r=await context.request.post(base+'/api/session',{headers,data:{displayName:'Peer-'+i+'-'+suffix}})
        assert.equal(r.status(),200)
        await grant(context,'viewer')
      }
      const cookie=(await context.cookies(base)).map(c=>c.name+'='+c.value).join('; ')
      const ws=new WebSocket(base.replace(/^http/,'ws')+'/api/editor/'+created.id,{headers:{Cookie:cookie,Origin:base}})
      extraSockets.push(ws)
      await once(ws,'open')
      ws.send(JSON.stringify({type:'hello',client:1000+i,marker:null,vector:'AA=='}))
      await expect(roster.locator('.avatar')).toHaveCount(2+i)
    }
    await expect(row.locator('.avatar')).toHaveCount(7)
    const colors=list=>list.locator('.avatar').evaluateAll(items=>items.map(el=>getComputedStyle(el).backgroundColor).sort())
    const editorColors=await colors(roster)
    assert.equal(new Set(editorColors).size,7)
    assert.deepEqual(await colors(row),editorColors)
  }finally{for(const ws of extraSockets)ws.terminate();await dashboard.close()}
  console.log('Passed keyboard and mouse selection, role controls and offline banner.')
}finally{
  if(path)await owner.request.delete(path,{headers})
  await browser.close()
}
