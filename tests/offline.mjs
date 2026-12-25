import assert from 'node:assert/strict'
import { mkdtemp, rm, readFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { randomUUID } from 'node:crypto'
import { chromium, expect } from '@playwright/test'

const base=process.env.BASE_URL || 'http://127.0.0.1:8080'
const profile=await mkdtemp(join(tmpdir(),'folio-offline-browser-'))
const launch=process.env.CHROME ? {channel:'chrome'} : {}
const browser=await chromium.launch(launch)
const owner=await browser.newPage()
const headers={'X-Workspace':'1'}
const documents=[]
let writer
async function startWriter(offline=false){
  writer=await chromium.launchPersistentContext(profile,{...launch,offline})
  const page=writer.pages()[0]
  await page.goto(base)
  return page
}
async function signIn(page,prefix){
  await page.getByLabel('Display name').fill(prefix+randomUUID().slice(0,8))
  await page.getByRole('button',{name:/Continue/}).click()
  await expect(page.getByRole('heading',{name:/documents/})).toBeVisible()
}
const content=page=>page.getByLabel('Document content')
async function saved(page){await expect(page.getByText(/^(owner|editor) · Saved$/)).toBeVisible()}
async function disconnect(page){
  await page.evaluate(async()=>{await navigator.serviceWorker.ready})
  await writer.setOffline(true)
  await expect(page.getByText(/editor · Offline/)).toBeVisible()
  await expect(page.getByText(/You are offline. Keep editing/)).toBeVisible()
}
async function append(page,value){
  await content(page).click()
  await content(page).press('Control+End')
  await page.keyboard.insertText(value)
}
try {
  await owner.goto(base)
  await signIn(owner,'Online-')
  let page=await startWriter()
  await signIn(page,'Offline-')
  for(const scenario of ['merge','restore','downgrade','revoke','delete']){
    const title='Restart '+scenario
    const create=await owner.request.post(base+'/api/documents',{headers})
    assert.equal(create.status(),201)
    const {id}=await create.json()
    const path=base+'/api/documents/'+id
    documents.push(path)
    assert.equal((await owner.request.patch(path,{headers,data:{title}})).status(),200)
    const link=await (await owner.request.post(path+'/links',{headers,data:{role:'editor'}})).json()
    assert.equal((await page.request.post(base+'/api/invitations/join',{headers,data:{token:link.token}})).status(),200)
    await owner.goto(base)
    await owner.getByRole('button',{name:title,exact:true}).click()
    await saved(owner)
    await content(owner).fill('Shared baseline.')
    await saved(owner)
    const version=await (await owner.request.post(path+'/versions',{headers,data:{label:'Baseline'}})).json()
    if(scenario==='downgrade'){
      const readLink=await (await owner.request.post(path+'/links',{headers,data:{role:'viewer'}})).json()
      assert.equal((await page.request.post(base+'/api/invitations/join',{headers,data:{token:readLink.token}})).status(),200)
    }
    await page.goto(base)
    await page.getByRole('button',{name:title,exact:true}).click()
    await expect(content(page)).toContainText('Shared baseline.')
    await saved(page)
    await expect(page.locator('.offline-banner button')).toHaveCount(0)
    await disconnect(page)
    await append(page,' Offline '+scenario+'.')
    await expect(page.locator('.save-state').filter({hasText:/[1-9]\d* pending/})).toBeVisible()
    await writer.close()

    await append(owner,' Online update.')
    await saved(owner)
    if(scenario==='restore')assert.equal((await owner.request.post(path+'/versions/'+version.id+'/restore',{headers,data:{}})).status(),201)
    if(scenario==='revoke'||scenario==='downgrade')assert.equal((await owner.request.delete(path+'/links/'+link.id,{headers})).status(),204)

    if(scenario==='delete'){
      assert.equal((await owner.request.delete(path,{headers})).status(),204)
      documents.pop()
    }
    // A fresh browser process opens its cached application shell without a network.
    page=await startWriter(true)
    await page.getByRole('button',{name:title,exact:true}).click()
    await expect(content(page)).toContainText('Offline '+scenario+'.')
    await expect(page.locator('.save-state').filter({hasText:/[1-9]\d* pending/})).toBeVisible()
    await writer.setOffline(false)
    if(scenario==='merge'){
      await saved(page)
      await expect(page.getByText(/You are offline. Keep editing/)).toHaveCount(0)
      for(const client of [page,owner]){
        await expect(content(client)).toContainText('Offline merge.')
        await expect(content(client)).toContainText('Online update.')
      }
      const checkpoint=await (await owner.request.post(path+'/versions',{headers,data:{label:'Merged'}})).json()
      const {text}=await (await owner.request.get(path+'/versions/'+checkpoint.id)).json()
      for(const fragment of ['Shared baseline.','Offline merge.','Online update.'])assert.equal(text.split(fragment).length,2)
      await expect(page.locator('.save-state').filter({hasText:/[1-9]\d* pending/})).toHaveCount(0)
    }else{
      const inaccessible=scenario==='revoke'||scenario==='delete'
      const selector=inaccessible?'.library .blocked-notice':'.writing-room .blocked-notice'
      const banner=page.locator(selector)
      const localText='Shared baseline. Offline '+scenario+'.'
      await expect(banner.getByText('Sync blocked')).toBeVisible()
      await expect(banner).toContainText(title)
      await expect(banner).toContainText(scenario==='restore'?'restored':inaccessible?'no longer available':'editing access changed')
      await expect(page.getByText('View draft')).toHaveCount(0)
      await writer.grantPermissions(['clipboard-read','clipboard-write'],{origin:base})
      await page.bringToFront()
      await banner.getByRole('button',{name:'Copy',exact:true}).click()
      await expect(banner.getByText('Copied',{exact:true})).toBeVisible()
      assert.equal(await page.evaluate(()=>navigator.clipboard.readText()),localText)
      const downloading=page.waitForEvent('download')
      await banner.getByRole('button',{name:'Download Markdown'}).click()
      const file=await downloading
      assert.equal(file.suggestedFilename(),'Unsynced - '+title+'.md')
      assert.equal(await readFile(await file.path(),'utf8'),localText)
      const discard=banner.getByRole('button',{name:'Discard',exact:true})
      await discard.click()
      await page.getByRole('button',{name:'Cancel',exact:true}).click()
      await expect(banner).toBeVisible()
      await writer.close()
      page=await startWriter()
      if(!inaccessible)await page.getByRole('button',{name:title,exact:true}).click()
      const reopened=page.locator(selector)
      await expect(reopened.getByText('Sync blocked')).toBeVisible()
      await page.setViewportSize({width:360,height:740})
      assert.ok(await reopened.evaluate(el=>el.scrollWidth<=el.clientWidth))
      await reopened.getByRole('button',{name:'Discard',exact:true}).click()
      await page.getByRole('button',{name:'Discard changes',exact:true}).click()
      await expect(reopened).toHaveCount(0)
      await page.setViewportSize({width:1280,height:720})
      if(scenario==='downgrade'){
        await expect(page.locator('.role-pill[data-status=Saved]').filter({hasText:'viewer'})).toBeVisible()
        await expect(content(page)).not.toContainText('Offline downgrade.')
      }
      if(scenario!=='delete')await expect(content(owner)).not.toContainText('Offline '+scenario+'.')
      await page.reload()
      if(!inaccessible)await page.getByRole('button',{name:title,exact:true}).click()
      await expect(page.locator(inaccessible?'.library':'.writing-room')).toBeVisible()
      await expect(page.locator('.blocked-notice')).toHaveCount(0)
    }
    console.log('Passed browser restart while offline and reconnect after '+scenario)
  }
}finally{
  for(const url of documents)await owner.request.delete(url,{headers}).catch(()=>{})
  await writer?.close()
  await browser.close()
  await rm(profile,{recursive:true,force:true})
}
