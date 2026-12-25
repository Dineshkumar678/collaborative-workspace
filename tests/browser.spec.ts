import { test, expect } from '@playwright/test'
import { randomUUID } from 'node:crypto'

test.use({ launchOptions: process.env.CHROME ? {channel:'chrome'} : {} })
test('two browser sessions, collision, reload and release', async ({browser, page}) => {
  const name = 'Ravi-' + randomUUID() + 'Testing'
  const mobile = await browser.newPage({ viewport:{width:375,height:720} })
  for (const client of [page, mobile]) {
    await client.goto(process.env.BASE_URL || 'http://127.0.0.1:8080')
    await client.getByLabel('Display name').fill(name)
    await client.getByRole('button', { name:/Continue/ }).click()
    if (client === page) {
      await expect(page.getByRole('button',{name:'Account for '+name})).toBeVisible()
      await expect(page.getByText('Your document list is empty.')).toBeVisible()
    }
  }
  await expect(mobile.getByRole('alert')).toContainText('signed in')
  const field=mobile.getByLabel('Display name')
  await expect(field).toHaveAttribute('aria-invalid','true')
  await expect(field).toHaveAccessibleDescription(new RegExp(name))
  await expect(mobile.locator('#name + #name-error + button')).toHaveText('Continue')
  for (const width of [320, 375, 768, 1440]) {
    await mobile.setViewportSize({width,height:720})
    const input = await field.boundingBox()
    const alert = await mobile.getByRole('alert').boundingBox()
    const button = await mobile.getByRole('button',{name:'Continue'}).boundingBox()
    expect(await mobile.evaluate(()=>document.documentElement.scrollWidth)).toBeLessThanOrEqual(width)
    expect(alert!.y).toBeGreaterThanOrEqual(input!.y + input!.height)
    expect(button!.y).toBeGreaterThanOrEqual(alert!.y + alert!.height)
    expect(button!.x).toBe(input!.x)
    expect(button!.width).toBe(input!.width)
  }
  await field.fill('Another name')
  await expect(mobile.getByRole('alert')).toHaveCount(0)
  await field.fill(name)
  await page.reload()
  await expect(page.getByRole('button',{name:'Account for '+name})).toBeVisible()
  await page.getByRole('button',{name:'Account for '+name}).click()
  await page.getByRole('button', { name: 'Sign out' }).click()
  await expect(page.getByLabel('Display name')).toBeVisible()
  await mobile.getByRole('button', { name:/Continue/ }).click()
  await expect(mobile.getByRole('button',{name:'Account for '+name})).toBeVisible()
  await mobile.getByRole('button',{name:'Account for '+name}).click()
  await mobile.getByRole('button', { name: 'Sign out' }).click()
  await expect(mobile.getByLabel('Display name')).toBeVisible()
  await mobile.close()
})

test('dashboard retries, retains the last list on a failed refresh and handles expiry', async ({page}) => {
  const name = 'List-' + randomUUID().slice(0, 8)
  let calls = 0
  await page.route('**/api/documents', route => {
    calls++
    if (calls === 1 || calls === 3) return route.fulfill({status: 503})
    if (calls === 4) return route.fulfill({status: 401})
    return route.fulfill({json: {documents: [{
      id: 'sample', title: 'Meeting notes', role: 'viewer', owner: {id:'owner', displayName:'Priya'},
      updatedAt: new Date(Date.now() - 120000).toISOString(), onlineUsers: []
    }]}})
  })
  await page.goto(process.env.BASE_URL || 'http://127.0.0.1:8080')
  await page.getByLabel('Display name').fill(name)
  await page.getByRole('button', { name:/Continue/ }).click()
  await expect(page.getByRole('alert')).toContainText('load your documents')
  await expect(page.getByText('Your document list is empty.')).toHaveCount(0)
  await page.getByRole('button', {name:'Try again'}).click()
  await expect(page.getByText('Meeting notes')).toBeVisible()
  await expect(page.locator('time')).toHaveText(/^Edited .+\d/)
  await page.getByRole('button',{name:'List view'}).click()
  await expect(page.locator('time')).toContainText('2 minutes ago')
  await page.getByRole('button',{name:'Account for '+name}).click()
  await page.getByRole('button', {name:'Refresh'}).click()
  await expect(page.getByRole('alert')).toContainText('outdated')
  await expect(page.getByText('Meeting notes')).toBeVisible()
  await page.getByRole('button', {name:'Try again'}).click()
  await expect(page.getByLabel('Display name')).toBeVisible()
  await expect(page.getByText('Meeting notes')).toHaveCount(0)
})

test('new documents are private, distinct and persistent', async ({page, browser}) => {
  const base = process.env.BASE_URL || 'http://127.0.0.1:8080'
  const other = await browser.newPage()
  for (const client of [page, other]) {
    await client.goto(base)
    await client.getByLabel('Display name').fill('User-' + randomUUID().slice(0, 8))
    await client.getByRole('button', {name:/Continue/}).click()
    await expect(client.getByText('Your document list is empty.')).toBeVisible()
  }
  const ids = []
  for (let i = 0; i < 2; i++) {
    const result = page.waitForResponse(r => r.url().endsWith('/api/documents') && r.request().method() === 'POST')
    await page.getByRole('button', {name:'New document'}).click()
    const response = await result
    expect(response.status()).toBe(201)
    ids.push((await response.json()).id)
    await expect(page.getByRole('heading', {name:'Untitled document',exact:true})).toBeVisible()
    await page.getByRole('button', {name:/All documents/}).click()
  }
  expect(ids[0]).not.toBe(ids[1])
  await page.reload()
  await expect(page.getByText('Untitled document')).toHaveCount(2)
  await other.reload()
  await expect(other.getByText('Your document list is empty.')).toBeVisible()
  await other.close()
})

test('owner renames a private document and another account cannot change it', async ({page, browser}) => {
  const base = process.env.BASE_URL || 'http://127.0.0.1:8080'
  const other = await browser.newPage()
  for (const client of [page, other]) {
    await client.goto(base)
    await client.getByLabel('Display name').fill('User-' + randomUUID().slice(0, 8))
    await client.getByRole('button', {name:/Continue/}).click()
    await expect(client.getByText('Your document list is empty.')).toBeVisible()
  }
  const created = page.waitForResponse(r => r.request().method() === 'POST' && r.url().endsWith('/documents'))
  await page.getByRole('button', {name:'New document'}).click()
  const {id} = await (await created).json()
  const url = base + '/api/documents/' + id
  const headers = {'X-Workspace':'1'}
  expect((await other.request.patch(url, {headers, data:{title:'Forbidden'}})).status()).toBe(403)
  expect((await page.request.patch(url, {headers, data:{title:'   '}})).status()).toBe(400)
  await page.getByRole('button',{name:'Document actions'}).click()
  await page.getByRole('button', {name:'Rename'}).click()
  const field=page.getByLabel('Document title')
  expect((await field.boundingBox())!.width).toBeLessThanOrEqual(256)
  await expect(page.locator('.rename button')).toHaveCount(0)
  await field.fill('  Budget report  ')
  await page.getByLabel('Document title').press('Enter')
  await expect(page.getByRole('heading', {name:'Budget report'})).toBeVisible()
  await page.reload()
  await expect(page.getByText('Budget report')).toBeVisible()
  await other.close()
})

test('deletion requires confirmation and persists across reload', async ({page}) => {
  await page.goto(process.env.BASE_URL || 'http://127.0.0.1:8080')
  await page.getByLabel('Display name').fill('Owner-' + randomUUID().slice(0,8))
  await page.getByRole('button', {name:/Continue/}).click()
  await page.getByRole('button', {name:'New document'}).click()
  const remove = page.getByRole('button', {name:'Delete'})
  await page.getByRole('button',{name:'Document actions'}).click()
  await remove.click()
  await page.getByRole('dialog').getByRole('button',{name:'Cancel'}).click()
  await expect(page.getByRole('heading', {name:'Untitled document',exact:true})).toBeVisible()
  await page.getByRole('button',{name:'Document actions'}).click()
  await remove.click()
  await page.getByRole('dialog').getByRole('button',{name:'Delete document'}).click()
  await expect(page.getByText('Your document list is empty.')).toBeVisible()
  await page.reload()
  await expect(page.getByText('Your document list is empty.')).toBeVisible()
})

test('a lost creation response refreshes the list without a second POST', async ({page}) => {
  let submissions = 0
  await page.route('**/api/documents', async route => {
    if (route.request().method() !== 'POST') return route.continue()
    submissions++
    await route.fetch()
    await route.abort()
  })
  await page.goto(process.env.BASE_URL || 'http://127.0.0.1:8080')
  await page.getByLabel('Display name').fill('Lost-' + randomUUID().slice(0,8))
  await page.getByRole('button', {name:/Continue/}).click()
  await page.getByRole('button', {name:'New document'}).click()
  await expect(page.getByRole('alert')).toContainText('confirm the change')
  await expect(page.getByRole('button', {name:'Untitled document',exact:true})).toHaveCount(1)
  expect(submissions).toBe(1)
})

test('a second dashboard tab follows create, rename and deletion', async ({page, context}) => {
  const base = process.env.BASE_URL || 'http://127.0.0.1:8080'
  await page.goto(base)
  await page.getByLabel('Display name').fill('Tabs-' + randomUUID().slice(0,8))
  await page.getByRole('button', {name:/Continue/}).click()
  await expect(page.getByText('Your document list is empty.')).toBeVisible()
  const other = await context.newPage()
  await other.goto(base)
  await expect(other.getByText('Your document list is empty.')).toBeVisible()
  await page.getByRole('button', {name:'New document'}).click()
  await expect(other.getByText('Untitled document')).toBeVisible()
  await page.getByRole('button',{name:'Document actions'}).click()
  await page.getByRole('button', {name:'Rename'}).click()
  await page.getByLabel('Document title').fill('Updates')
  await page.getByLabel('Document title').press('Enter')
  await expect(other.getByText('Updates')).toBeVisible()
  await page.getByRole('button',{name:'Document actions'}).click()
  await page.getByRole('button', {name:'Delete'}).click()
  await page.getByRole('dialog').getByRole('button',{name:'Delete document'}).click()
  await expect(other.getByText('Your document list is empty.')).toBeVisible()
})

test('reconnect fetches changes missed by an open dashboard', async ({ page }) => {
  const base = process.env.BASE_URL || 'http://127.0.0.1:8080'
  let connections = 0
  await page.routeWebSocket('**/api/dashboard', socket => {
    connections++
    socket.send(JSON.stringify({ type: 'ready' }))
    if (connections === 1) setTimeout(() => void socket.close({code: 1012}), 400)
  })
  let requests = 0
  await page.route('**/api/documents', async route => {
    requests++
    const documents = requests === 1 ? [] : [{
      id: 'sample', title: 'While away', role:'viewer', owner:{ id:'id', displayName:'Alex' },
      updatedAt: new Date().toISOString(), onlineUsers:[]
    }]
    await route.fulfill({json:{documents}})
  })
  await page.goto(base)
  await page.getByLabel('Display name').fill('Rejoin-' + randomUUID().slice(0,8))
  await page.getByRole('button', {name:/Continue/}).click()
  await expect(page.getByText('Your document list is empty.')).toBeVisible()
  await expect(page.getByText('While away')).toBeVisible()
  expect(connections).toBe(2)
  expect(requests).toBe(2)
})

test('two authors converge, undo locally, reconnect and lose write access on revocation', async ({page, browser}) => {
  test.setTimeout(60000)
  const base = process.env.BASE_URL || 'http://127.0.0.1:8080'
  const guest = await browser.newPage()
  const suffix = randomUUID().slice(0,8)
  await page.goto(base)
  await page.getByLabel('Display name').fill('Owner-'+suffix)
  await page.getByRole('button',{name:/Continue/}).click()
  await page.getByRole('button',{name:'New document'}).click()
  await page.getByRole('button',{name:'Share',exact:true}).click()
  await page.getByRole('button',{name:'Edit',exact:true}).click()
  await page.getByRole('button',{name:'Create link'}).click()
  await guest.goto(await page.getByLabel('New sharing link').inputValue())
  await page.getByLabel('Close sharing').click()
  await expect(guest.locator('.invitation h1')).toContainText('Owner-'+suffix)
  await expect(guest.locator('.access-badge')).toHaveText('editor')
  await guest.getByLabel('Display name').fill('Guest-'+suffix)
  await guest.getByRole('button',{name:'Open document'}).click()
  const mine = page.getByLabel('Document content')
  const theirs = guest.getByLabel('Document content')
  await expect(guest.getByText('editor · Saved')).toBeVisible()
  await mine.fill('First')
  await expect(theirs).toContainText('First')
  await theirs.press('Control+End')
  await theirs.press('X')
  await expect(mine).toContainText('X')
  await guest.getByRole('button',{name:'Undo',exact:true}).click()
  await expect(mine).toContainText('First')
  await expect(mine).not.toContainText('X')
  await guest.getByRole('button',{name:'Redo',exact:true}).click()
  await expect(mine).toContainText('X')
  const people=page.getByRole('list',{name:'Online participants'})
  await expect(people.getByText('Guest-'+suffix)).toBeVisible()
  await expect(people.locator('.avatar')).toHaveCount(2)
  const colors=await people.locator('.avatar').evaluateAll(items=>items.map(item=>getComputedStyle(item).backgroundColor))
  expect(new Set(colors).size).toBe(2)
  await guest.reload()
  await guest.getByRole('button',{name:'Untitled document',exact:true}).click()
  await expect(theirs).toContainText('X')
  await page.getByRole('button',{name:'Share',exact:true}).click()
  await page.getByRole('button',{name:'Revoke link'}).click()
  await expect(guest.getByText('Your document list is empty.')).toBeVisible()
  await guest.close()
})

test('discussions follow selected text and preserve the conversation after deletion',async({page})=>{
  await page.goto(process.env.BASE_URL || 'http://127.0.0.1:8080')
  await page.getByLabel('Display name').fill('Discussion-'+randomUUID().slice(0,8))
  await page.getByRole('button',{name:/Continue/}).click()
  await page.getByRole('button',{name:'New document'}).click()
  const editor=page.getByLabel('Document content')
  await expect(page.getByText('owner · Saved')).toBeVisible()
  await editor.fill('ABCDE')
  await expect(page.getByText('owner · Saved')).toBeVisible()
  await editor.press('Home')
  for (const key of ['ArrowRight','ArrowRight','Shift+ArrowRight','Shift+ArrowRight']) await editor.press(key)
  const add=page.getByRole('button',{name:'Add comment'})
  await expect(add).toBeInViewport()
  await expect(page.getByLabel('Discussion message')).toHaveCount(0)
  await expect(page.locator('.room-panel')).toBeHidden()
  expect(await page.evaluate(()=>window.getSelection()?.toString())).toBe('CD')
  await add.click()
  await expect(page.getByLabel('Discussion message')).toBeFocused()
  await page.getByLabel('Discussion message').fill('Check this passage')
  await page.getByRole('button',{name:'Comment',exact:true}).click()
  await expect(page.getByText('Check this passage')).toBeVisible()
  const posted=page.locator('.thread-message time')
  await expect(posted).toBeVisible()
  await page.getByRole('button',{name:'Show passage'}).click()
  await editor.press('ArrowLeft')
  await editor.press('Delete')
  await expect(page.getByRole('button',{name:'Show passage'})).toBeVisible()
  await editor.press('Delete')
  await expect(page.getByText('Orphaned')).toBeVisible()
  await expect(page.getByText('CD',{exact:true})).toBeVisible()
  await page.getByRole('button',{name:'Reply',exact:true}).click()
  await page.getByLabel('Discussion message').fill('Handled')
  await page.getByRole('button',{name:'Post reply'}).click()
  await page.getByRole('button',{name:'Resolve',exact:true}).click()
  await expect(page.getByRole('button',{name:'Resolved',exact:true})).toBeDisabled()
  await expect(posted).toHaveCount(2)
  for(const time of await posted.all()){
    await expect(time).toBeVisible()
    const local=await time.evaluate(el=>new Intl.DateTimeFormat(undefined,{dateStyle:'medium',timeStyle:'short'}).format(new Date(el.getAttribute('datetime')!)))
    await expect(time).toHaveText(local)
  }
  await expect(page.locator('.thread-message p').first()).toHaveCSS('text-decoration-line','line-through')
  await expect(page.locator('.thread-message p').last()).toHaveCSS('text-decoration-line','line-through')
})

test('idle snapshot, named preview and restore preserve the replaced head',async({page})=>{
  test.setTimeout(80000)
  await page.goto(process.env.BASE_URL || 'http://127.0.0.1:8080')
  await page.getByLabel('Display name').fill('History-'+randomUUID().slice(0,8))
  await page.getByRole('button',{name:/Continue/}).click()
  await page.getByRole('button',{name:'New document'}).click()
  await expect(page.getByText('owner · Saved')).toBeVisible()
  const content=page.getByLabel('Document content')
  await content.fill('First draft')
  await page.getByRole('button',{name:'Version history'}).click()
  await expect(page.getByText('Auto-save',{exact:true})).toBeVisible({timeout:45000})
  await page.getByLabel('Version name').fill('First review')
  await page.getByRole('button',{name:'Save version'}).click()
  const row=page.getByRole('listitem').filter({hasText:'First review'})
  await row.getByRole('button').click()
  await expect(page.locator('pre')).toHaveText('First draft')
  await page.getByRole('button',{name:'Close history',exact:true}).click()
  await content.press('Control+End')
  await page.keyboard.insertText(' amended')
  await expect(page.getByText('owner · Saved')).toBeVisible()
  await page.getByRole('button',{name:'Version history'}).click()
  await expect(content).toBeVisible()
  await expect(page.locator('dialog[open]')).toHaveCount(0)
  await row.getByRole('button').click()
  await expect(page.locator('pre')).toHaveText('First draft')
  await expect(content).toBeHidden()
  await expect(page.locator('.editing-bar .restore-action')).toBeVisible()
  await page.getByRole('button',{name:'Restore this version'}).click()
  await page.keyboard.press('Escape')
  await expect(page.locator('.preview-status')).toBeVisible()
  await page.getByRole('button',{name:'Restore this version'}).click()
  await page.getByRole('dialog').getByRole('button',{name:'Restore version'}).click()
  await expect(content).toHaveText('First draft')
  await page.reload()
  await page.getByRole('button',{name:'Untitled document',exact:true}).click()
  await expect(content).toHaveText('First draft')
  await page.getByRole('button',{name:'Version history'}).click()
  await page.getByRole('listitem').filter({hasText:'Auto-save'}).first().getByRole('button').click()
  await expect(page.locator('pre')).toHaveText('First draft amended')
})

test('dashboard keeps long titles, participant lists and menus within the viewport',async({page})=>{
  const title='W'.repeat(255)
  const owner={id:'user',displayName:'M'.repeat(48)}
  const onlineUsers=Array.from({length:9},(_,i)=>({id:String(i),displayName:'Alex '+i,color:'#315ad5'}))
  const updatedAt=new Date().toISOString()
  await page.route('**/api/documents',route=>route.fulfill({json:{documents:[
    {id:'one',title,owner,onlineUsers,updatedAt,role:'commenter'},
    {id:'two',title:'Q1 Plan',owner,onlineUsers:[],updatedAt,role:'owner'}
  ]}}))
  await page.goto(process.env.BASE_URL || 'http://127.0.0.1:8080')
  await page.getByLabel('Display name').fill('Layout-'+randomUUID().slice(0,8))
  await page.getByRole('button',{name:'Continue'}).click()
  await expect(page.getByRole('heading',{name:'Your documents'})).toBeVisible()
  await page.getByRole('button',{name:'List view'}).click()
  for(const width of [320,375,430,761,960,1440]){
    await page.setViewportSize({width,height:680})
    await page.getByRole('button',{name:'Actions for Q1 Plan'}).click()
    const rename=page.getByRole('button',{name:'Rename',exact:true})
    await expect(rename).toBeInViewport()
    await expect(page.getByRole('button',{name:'Delete',exact:true})).toBeInViewport()
    expect(await page.evaluate(()=>document.documentElement.scrollWidth)).toBeLessThanOrEqual(width)
    expect(await page.locator('.document-row > *').evaluateAll(cells=>cells.every(cell=>cell.scrollWidth<=cell.clientWidth+1))).toBe(true)
    await page.keyboard.press('Escape')
  }
  await page.getByRole('button',{name:'Actions for '+title}).click()
  await expect(page.getByRole('button',{name:'Open document'})).toBeVisible()
  await expect(page.getByRole('button',{name:'Delete'})).toHaveCount(0)
})


test('owner can rename and delete from the dashboard menu',async({page})=>{
  await page.goto(process.env.BASE_URL || 'http://127.0.0.1:8080')
  await page.getByLabel('Display name').fill('Menu-'+randomUUID().slice(0,8))
  await page.getByRole('button',{name:'Continue'}).click()
  await page.getByRole('button',{name:'New document'}).click()
  await page.getByRole('button',{name:/All documents/}).click()
  await page.getByRole('button',{name:'Actions for Untitled document'}).click()
  await page.getByRole('button',{name:'Rename'}).click()
  await page.getByLabel('Document title').fill('Q1 Plan')
  await page.getByRole('heading',{name:'Your documents'}).click()
  await page.getByRole('button',{name:'Actions for Q1 Plan'}).click()
  await page.getByRole('button',{name:'Delete',exact:true}).click()
  await page.getByRole('dialog').getByRole('button',{name:'Delete document'}).click()
  await expect(page.getByText('Your document list is empty.')).toBeVisible()
})

test('editor fits long titles, participant names and unbroken text',async({page})=>{
  const base=process.env.BASE_URL || 'http://127.0.0.1:8080'
  const headers={'X-Workspace':'1'}
  await page.goto(base)
  const name='Contributor-'+randomUUID()
  await page.request.post(base+'/api/session',{headers,data:{displayName:name}})
  const {id}=await (await page.request.post(base+'/api/documents',{headers})).json()
  const path=base+'/api/documents/'+id
  try {
    const title='W'.repeat(120)
    expect((await page.request.patch(path,{headers,data:{title}})).ok()).toBeTruthy()
    await page.reload()
    await page.getByRole('button',{name:title,exact:true}).click()
    await expect(page.locator('[data-status=Saved]')).toBeVisible()
    const content=page.getByLabel('Document content')
    for(const width of [360,960]){
      await page.setViewportSize({width,height:700})
      await content.click()
      const finish=await page.evaluateHandle(()=>{
        const badge=document.querySelector('.save-state')!
        const positions=new Set<string>()
        const states:string[]=[]
        const sample=()=>{
          const state=badge.getAttribute('data-status')!
          if(states.at(-1)!==state)states.push(state)
          positions.add(JSON.stringify(['.participants','.save-state','.editing-tools','.cm-line'].map(selector=>{
            const {x,y,width}=document.querySelector(selector)!.getBoundingClientRect()
            return [x,y,width]
          })))
        }
        sample()
        const observer=new MutationObserver(sample)
        observer.observe(document.querySelector('.writing-room')!,{subtree:true,childList:true,attributes:true,characterData:true})
        return ()=>{sample();observer.disconnect();return {states,positions:[...positions]}}
      })
      await page.keyboard.type('Folio',{delay:90})
      await expect(page.locator('[data-status=Saved]')).toBeVisible()
      const result=await finish.evaluate(read=>read())
      expect(result.states).toEqual(['Saved','Syncing','Saved'])
      expect(result.positions,'typing at '+width).toHaveLength(1)
      await finish.dispose()
    }
    await page.getByLabel('Document content').fill('M'.repeat(500))
    await expect(page.locator('footer')).toContainText(name)
    for(const width of [320,360,430,768,810,960,1440]){
      await page.setViewportSize({width,height:700})
      await expect(page.getByRole('button',{name:'Share',exact:true})).toBeInViewport()
      await expect(page.locator('footer time')).toBeInViewport()
      const overflow=await page.evaluate(()=>[document.documentElement,...document.querySelectorAll('.writing-page,.editing-bar,.editing-tools,footer,.cm-scroller')]
        .filter(el=>el.scrollWidth>el.clientWidth+1).map(el=>el.className))
      expect(overflow,'width '+width).toEqual([])
      if(width<=800)await page.getByLabel('Show documents').click()
      await expect(page.locator('.doc-nav [aria-current]')).toHaveText(title)
      await page.locator('.doc-nav [aria-current]').click()
    }
    await page.getByRole('button',{name:'All documents'}).click()
    await expect(page.getByRole('heading',{name:'Your documents'})).toBeVisible()
  } finally {
    await page.request.delete(path,{headers})
    await page.request.delete(base+'/api/session',{headers})
  }
})

test('comment layout keeps long passages and replies inside the editor and thread panel',async({page})=>{
  const base=process.env.BASE_URL || 'http://127.0.0.1:8080'
  const headers={'X-Workspace':'1'}
  await page.goto(base)
  await page.request.post(base+'/api/session',{headers,data:{displayName:'Commenter-'+randomUUID()}})
  const {id}=await (await page.request.post(base+'/api/documents',{headers})).json()
  const path=base+'/api/documents/'+id
  try{
    await page.reload()
    await page.getByRole('button',{name:'Untitled document',exact:true}).click()
    await expect(page.locator('[data-status=Saved]')).toBeVisible()
    const editor=page.getByLabel('Document content')
    const quote='Q'.repeat(100)
    await editor.fill(quote+' end')
    await expect(page.locator('[data-status=Saved]')).toBeVisible()
    const select=async()=>{
      await page.locator('.cm-line').first().dblclick({position:{x:5,y:9}})
      await page.getByRole('button',{name:'Add comment'}).click()
      await expect(page.locator('.comment-highlight')).toHaveText(quote)
    }
    await select()
    await page.getByPlaceholder('Write a comment…').fill('A'.repeat(450))
    await page.getByRole('button',{name:'Comment',exact:true}).click()
    await page.getByRole('button',{name:'Reply',exact:true}).click()
    await page.getByPlaceholder('Write a reply…').fill('B'.repeat(420))
    await page.getByRole('button',{name:'Post reply'}).click()
    await expect(page.locator('.thread-message')).toHaveCount(2)
    await expect(page.getByRole('button',{name:'Comments 1'})).toBeVisible()
    await select()
    for(const width of [320,375,768,801,960,1280]){
      await page.setViewportSize({width,height:740})
      const form=page.locator('.inline-composer form')
      await form.scrollIntoViewIfNeeded()
      await expect(form).toBeInViewport()
      const card=await form.boundingBox()
      const panel=await page.locator('.room-panel').boundingBox()
      if(width<=800)expect(card!.y+card!.height).toBeLessThanOrEqual(panel!.y+1)
      else expect(card!.x+card!.width).toBeLessThanOrEqual(panel!.x)
      const overflow=await page.evaluate(()=>[document.documentElement,...document.querySelectorAll('.writing-page,.cm-scroller,.room-panel,.thread,.inline-composer')]
        .filter(el=>el.scrollWidth>el.clientWidth+1).map(el=>el.className))
      expect(overflow,'width '+width).toEqual([])
    }
    await page.getByRole('button',{name:'Resolve',exact:true}).click()
    await expect(page.getByRole('button',{name:'Comments 0'})).toBeVisible()
    await expect(page.getByRole('button',{name:'Reply',exact:true})).toHaveCount(0)
  }finally{
    await page.request.delete(path,{headers})
    await page.request.delete(base+'/api/session',{headers})
  }
})

test('search, pagination, in-place renaming and editor Home',async({page})=>{
  test.setTimeout(60000)
  const base=process.env.BASE_URL || 'http://127.0.0.1:8080'
  const headers={'X-Workspace':'1'}
  const paths:string[]=[]
  await page.goto(base)
  await page.request.post(base+'/api/session',{headers,data:{displayName:'Nav-'+randomUUID()}})
  try{
    for(let i=0;i<11;i++){
      const created=await page.request.post(base+'/api/documents',{headers})
      expect(created.status()).toBe(201)
      paths.push(base+'/api/documents/'+(await created.json()).id)
      if(i===0)await page.request.patch(paths[0],{headers,data:{title:'Target document'}})
    }
    await page.reload()
    const button=(name:string)=>page.getByRole('button',{name,exact:true})
    const search=page.getByRole('searchbox',{name:'Search documents'})
    await expect(page.locator('.document-row')).toHaveCount(10)
    const pager=page.getByRole('navigation',{name:'Document pages'})
    const bottom=()=>pager.evaluate(el=>el.getBoundingClientRect().bottom)
    for(const width of [1366,320]){
      await page.setViewportSize({width,height:700})
      await expect.poll(bottom).toBe(700)
      const scroll=await page.locator('.library-scroll').evaluate(el=>{
        el.scrollTop=el.scrollHeight
        return el.scrollTop
      })
      expect(scroll).toBeGreaterThan(0)
      expect(await page.evaluate(()=>window.scrollY)).toBe(0)
      expect(await bottom()).toBe(700)
      await button('Next').click()
      await expect(page.getByText('Page 2 of 2')).toBeVisible()
      await expect.poll(bottom).toBe(700)
      if(width===1366)await button('Previous').click()
    }
    await button('Target document').click()
    for(const width of [960,320]){
      await page.setViewportSize({width,height:480})
      if(width===320)await button('Show documents').click()
      const create=button('+ New document')
      await expect(create).toBeInViewport()
      const top=(await create.boundingBox())!.y
      const scroll=await page.locator('.sidebar-documents').evaluate(list=>{
        list.scrollTop=list.scrollHeight
        return list.scrollTop
      })
      expect(scroll).toBeGreaterThan(0)
      await expect(create).toBeInViewport()
      expect((await create.boundingBox())!.y).toBe(top)
    }
    await page.setViewportSize({width:320,height:700})
    await button('Home').click()
    await expect(page.getByText('Page 2 of 2')).toBeVisible()
    await button('Previous').click()
    await search.fill(' missing ')
    await expect(page.getByText(/No matching documents/)).toBeVisible()
    await search.fill(' TARGET ')
    await expect(page.locator('.document-row')).toHaveCount(1)
    await button('Actions for Target document').click()
    await button('Rename').click()
    const title=page.getByLabel('Document title')
    await expect(page.locator('.document-row input')).toBeFocused()
    await title.fill('Cancel this')
    await title.press('Escape')
    await button('Target document').click()
    await page.locator('.rename-title').click()
    await expect(page.locator('.editing-title input')).toBeFocused()
    await expect(page.locator('.rename button')).toHaveCount(0)
    await title.fill('Target renamed')
    expect(await page.evaluate(()=>document.documentElement.scrollWidth)).toBeLessThanOrEqual(320)
    await title.press('Enter')
    await expect(page.getByRole('heading',{name:'Target renamed'})).toBeVisible()
    await button('Home').click()
    await expect(search).toHaveValue(' TARGET ')
    await expect(button('Target renamed')).toBeVisible()
    await search.clear()
    await expect(page.locator('.document-row')).toHaveCount(10)
  }finally{
    for(const path of paths)await page.request.delete(path,{headers})
    await page.request.delete(base+'/api/session',{headers})
  }
})

test('Screen 5 separates interleaved edits and exports the current Markdown offline',async({page,browser})=>{
  const base=process.env.BASE_URL || 'http://127.0.0.1:8080'
  const headers={'X-Workspace':'1'}
  const peer=await browser.newPage()
  const suffix=randomUUID().slice(0,8)
  const title='Q1 Plan.md'
  for(const [client,name] of [[page,'Alex'],[peer,'Priya']] as const){
    await client.goto(base)
    await client.request.post(base+'/api/session',{headers,data:{displayName:name+suffix}})
  }
  const {id}=await (await page.request.post(base+'/api/documents',{headers})).json()
  const path=base+'/api/documents/'+id
  try{
    await page.request.patch(path,{headers,data:{title}})
    const {token}=await (await page.request.post(path+'/links',{headers,data:{role:'editor'}})).json()
    await peer.request.post(base+'/api/invitations/join',{headers,data:{token}})
    for(const client of [page,peer]){
      await client.reload()
      await client.getByRole('button',{name:title,exact:true}).click()
      await expect(client.locator('[data-status=Saved]')).toBeVisible()
    }
    const mine=page.getByLabel('Document content')
    const theirs=peer.getByLabel('Document content')
    const button=(name:string)=>page.getByRole('button',{name,exact:true})
    await expect(button('Undo')).toBeDisabled()
    await mine.click()
    await page.keyboard.insertText('# Alex')
    await expect(theirs).toContainText('# Alex')
    await expect(peer.getByRole('button',{name:'Undo',exact:true})).toBeDisabled()
    await theirs.press('End')
    await peer.keyboard.insertText('\nPriya')
    await expect(mine).toContainText('Priya')
    await mine.locator('.cm-line').last().click()
    await mine.press('End')
    await page.keyboard.insertText('\nAnother')
    await expect(theirs).toContainText('Another')
    await mine.press('ControlOrMeta+z')
    await expect(theirs).not.toContainText('Another')
    await expect(theirs).toContainText('# Alex')
    await expect(theirs).toContainText('Priya')
    // Exercise Ctrl with lowercase z even on Mac, where Cmd normalizes Shift.
    await mine.press('Control+Shift+z')
    await expect(theirs).toContainText('Another')
    await mine.press('ControlOrMeta+z')
    await expect(theirs).not.toContainText('Another')
    await mine.press('ControlOrMeta+Shift+KeyZ')
    await expect(theirs).toContainText('Another')
    for(const width of [320,960]){
      await page.setViewportSize({width,height:730})
      await button('Undo').hover()
      const example=page.getByRole('tooltip')
      await expect(example).toBeVisible()
      await expect(example).toContainText('Only Alex’s last edit is gone.')
      expect(await example.evaluate(el=>el.scrollWidth<=el.clientWidth)).toBeTruthy()
      await page.keyboard.press('Escape')
      await expect(example).toHaveCount(0)
    }
    await button('Undo').click()
    await expect(theirs).not.toContainText('Another')
    await expect(button('Redo')).toBeEnabled()
    await button('Redo').click()
    await expect(theirs).toContainText('Another')
    await expect(button('Redo')).toBeDisabled()
    await expect(page.locator('[data-status=Saved]')).toBeVisible()
    await page.context().setOffline(true)
    await expect(page.locator('[data-status=Offline]')).toBeVisible()
    await page.setViewportSize({width:320,height:720})
    await mine.locator('.cm-line').last().click()
    await mine.press('End')
    await page.keyboard.insertText(' **offline** ✓')
    const downloading=page.waitForEvent('download')
    await button('Export Markdown').click()
    const file=await downloading
    expect(file.suggestedFilename()).toBe(title)
    const {readFile}=await import('node:fs/promises')
    expect(await readFile(await file.path(),'utf8')).toBe('# Alex\nPriya\nAnother **offline** ✓')
  }finally{
    await page.context().setOffline(false)
    await page.request.delete(path,{headers})
    for(const client of [page,peer])await client.request.delete(base+'/api/session',{headers})
    await peer.close()
  }
})

test('Screens 6–10 fit long text, open invitations once and enforce viewer access',async({page,browser})=>{
  test.setTimeout(90000)
  const base=process.env.BASE_URL || 'http://127.0.0.1:8080'
  const headers={'X-Workspace':'1'}
  const guest=await browser.newPage()
  const owner='Owner-'+randomUUID()
  const title='W'.repeat(120)
  const fit=async(client:typeof page)=>{
    for(const width of [320,375,768,960,1440]){
      await client.setViewportSize({width,height:700})
      // Let CodeMirror and the cursor ResizeObserver finish the new layout.
      await client.evaluate(()=>new Promise<void>(resolve=>requestAnimationFrame(()=>requestAnimationFrame(()=>resolve()))))
      for(const label of await client.locator('.cm-ySelectionInfo').all()){
        const bounds=await label.boundingBox()
        if(bounds){
          expect(bounds.x).toBeGreaterThanOrEqual(0)
          expect(bounds.x+bounds.width).toBeLessThanOrEqual(width)
        }
      }
      const overflow=await client.evaluate(()=>[document.documentElement,...document.querySelectorAll('dialog,.versions-menu,.version-page,.sharing,.invitation,.editing-bar,.writing-page,footer')]
        .filter(el=>el.scrollWidth>el.clientWidth+1).map(el=>el.className))
      expect(overflow,'width '+width).toEqual([])
    }
  }
  await page.goto(base)
  await page.request.post(base+'/api/session',{headers,data:{displayName:owner}})
  const {id}=await (await page.request.post(base+'/api/documents',{headers})).json()
  const path=base+'/api/documents/'+id
  try{
    await page.request.patch(path,{headers,data:{title}})
    await page.reload()
    await page.getByRole('button',{name:title,exact:true}).click()
    await expect(page.locator('[data-status=Saved]')).toBeVisible()
    await page.getByLabel('Document content').fill('X'.repeat(400))
    await expect(page.locator('[data-status=Saved]')).toBeVisible()
    await page.getByRole('button',{name:'Version history'}).click()
    await page.getByLabel('Version name').fill('L'.repeat(120))
    await page.getByRole('button',{name:'Save version'}).click()
    await page.locator('.versions-menu li').filter({hasText:'Manual'}).getByRole('button').click()
    await expect(page.locator('pre')).toHaveText('X'.repeat(400))
    await fit(page)
    await page.keyboard.press('Escape')
    await page.getByRole('button',{name:'Share',exact:true}).click()
    await page.getByRole('button',{name:'Create link'}).click()
    const link=await page.getByLabel('New sharing link').inputValue()
    await fit(page)
    await guest.goto(link)
    await expect(guest.locator('.invitation h1')).toContainText(owner)
    await fit(guest)
    await guest.getByLabel('Display name').fill('Reader-'+randomUUID())
    await guest.getByRole('button',{name:'Open document'}).click()
    await expect(guest.locator('.viewer-banner')).toBeVisible()
    await expect(guest.getByLabel('Document content')).toHaveAttribute('contenteditable','false')
    for(const name of ['Undo','Redo','Share'])await expect(guest.getByRole('button',{name,exact:true})).toHaveCount(0)
    await fit(guest)
    await guest.getByRole('button',{name:'Version history'}).click()
    await guest.locator('.versions-menu li').filter({hasText:'Manual'}).getByRole('button').click()
    await expect(guest.locator('pre')).toHaveText('X'.repeat(400))
    await expect(guest.getByRole('button',{name:/Restore|Save version/})).toHaveCount(0)
    const later=await page.request.post(path+'/versions',{headers,data:{label:'Newer save'}})
    expect(later.status()).toBe(201)
    await expect(guest.locator('.versions-menu')).toContainText('Newer save')
    await expect(guest.locator('.preview-status')).toHaveText('Previewing v1 · read-only')
    await guest.keyboard.press('Escape')
    await guest.getByRole('button',{name:'Home',exact:true}).click()
    await expect(guest.getByRole('button',{name:title,exact:true})).toBeVisible()
    await guest.goto(link)
    await expect(guest.getByRole('button',{name:'Open document'})).toBeEnabled()
    await expect(guest.getByLabel('Display name')).toHaveCount(0)
    await guest.getByRole('button',{name:'Open document'}).click()
    await expect(guest.locator('.viewer-banner')).toBeVisible()
    await page.getByRole('button',{name:'Revoke link'}).click()
    await expect(guest.getByText('Your document list is empty.')).toBeVisible()
    await guest.goto(link)
    await expect(guest.getByRole('alert')).toContainText('no longer available')
    await page.getByLabel('Close sharing').click()
    await page.context().setOffline(true)
    await expect(page.locator('.offline-banner')).toBeVisible()
    await page.locator('.cm-line').last().click()
    await page.keyboard.insertText('offline')
    await expect(page.locator('.offline-edit')).toContainText('offline')
    await expect(page.locator('.save-state')).toContainText('1 pending')
    await fit(page)
    await page.context().setOffline(false)
    await expect(page.locator('[data-status=Saved]')).toBeVisible()
    await expect(page.locator('.offline-edit')).toHaveCount(0)
  }finally{
    await page.context().setOffline(false)
    await page.request.delete(path,{headers})
    for(const client of [page,guest])await client.request.post(base+'/api/sign-out',{headers})
    await guest.close()
  }
})

test('sidebar actions rename in place and delete another document without leaving the editor',async({page})=>{
  await page.goto(process.env.BASE_URL || 'http://127.0.0.1:8080')
  await page.getByLabel('Display name').fill('Side-'+randomUUID().slice(0,8))
  const button=(name:string)=>page.getByRole('button',{name,exact:true})
  await button('Continue').click()
  await button('+ New document').click()
  const sidebar=page.locator('.sidebar-documents')
  await sidebar.getByLabel('Actions for Untitled document').click()
  await button('Rename').click()
  const input=sidebar.getByLabel('Document title')
  await expect(input).toBeFocused()
  await input.fill('First draft')
  await input.press('Enter')
  await expect(sidebar.locator('[aria-current]')).toHaveText('First draft')
  await button('+ New document').click()
  await expect(sidebar.locator('[aria-current]')).toHaveText('Untitled document')
  await page.setViewportSize({width:360,height:700})
  await button('Show documents').click()
  await button('Actions for First draft').click()
  await button('Rename').click()
  await input.fill('Old draft')
  await input.blur()
  await button('Actions for Old draft').click()
  await button('Delete').click()
  await button('Delete document').click()
  await expect(sidebar.locator('.sidebar-row')).toHaveCount(1)
  await expect(sidebar.locator('[aria-current]')).toHaveText('Untitled document')
})

test('only owners see members grouped by active link, including repeat joins and unused links',async({page,browser})=>{
  const base=process.env.BASE_URL || 'http://127.0.0.1:8080'
  const headers={'X-Workspace':'1'}
  const guests=[await browser.newContext(),await browser.newContext()]
  const names=['Priya-'+randomUUID(),'Rahul-'+randomUUID()]
  await page.request.post(base+'/api/session',{headers,data:{displayName:'Owner-'+randomUUID()}})
  const {id}=await (await page.request.post(base+'/api/documents',{headers})).json()
  const path=base+'/api/documents/'+id
  const click=(name:string)=>page.getByRole('button',{name,exact:true}).click()
  const current=page.locator('.sharing > .link-members')
  try{
    await page.goto(base)
    await click('Untitled document')
    await click('Share')
    await click('Create link')
    await expect(current).toHaveText('No one has joined yet')
    const token=(await page.getByLabel('New sharing link').inputValue()).split('/').pop()
    for(const [i,guest] of guests.entries()){
      await guest.request.post(base+'/api/session',{headers,data:{displayName:names[i]}})
      for(let n=0;n<2;n++){
        expect((await guest.request.post(base+'/api/invitations/join',{headers,data:{token}})).status()).toBe(200)
      }
      expect((await guest.request.get(path+'/links')).status()).toBe(403)
    }
    await click('Close sharing')
    await click('Share')
    await expect(current).toContainText('2 people joined')
    await expect(current.locator('li span:last-child')).toHaveText(names)
    expect(new Set(await current.locator('.avatar').evaluateAll(els=>els.map(el=>getComputedStyle(el).backgroundColor))).size).toBe(2)
    await click('New link')
    const old=page.locator('.other-links')
    await expect(old).toContainText('2 people joined')
    await expect(current).toHaveText('No one has joined yet')
    const second=(await page.getByLabel('New sharing link').inputValue()).split('/').pop()
    await guests[0].request.post(base+'/api/invitations/join',{headers,data:{token:second}})
    await click('Close sharing')
    await click('Share')
    await expect(current).toContainText('1 person joined')
    await expect(current.locator('li span:last-child')).toHaveText([names[0]])
    await page.setViewportSize({width:320,height:680})
    expect(await page.getByRole('dialog').evaluate(el=>el.scrollWidth<=el.clientWidth)).toBe(true)
    await old.getByText('Revoke link').click()
    await expect(old).toHaveCount(0)
    await expect(current).toContainText(names[0])
    await click('Close sharing')
    await click('Share')
    await expect(page.getByText('New link',{exact:true})).toBeEnabled()
    await expect(old).toHaveCount(0)
    await expect(current).toContainText('1 person joined')
  }finally{
    await page.request.delete(path,{headers})
    for(const guest of guests)await guest.close()
  }
})

test('grid previews saved text, opens from the page and remembers list mode',async({page,browser})=>{
  const base=process.env.BASE_URL || 'http://127.0.0.1:8080'
  const headers={'X-Workspace':'1'}
  const other=await browser.newContext()
  for(const client of [page,other])await client.request.post(base+'/api/session',{headers,data:{displayName:'Grid-'+randomUUID()}})
  const {id}=await (await page.request.post(base+'/api/documents',{headers})).json()
  const path=base+'/api/documents/'+id
  const click=(name:string)=>page.getByRole('button',{name,exact:true}).click()
  try{
    await page.request.patch(path,{headers,data:{title:'W'.repeat(255)}})
    await page.goto(base)
    const preview=page.locator('.page-preview')
    for(const width of [320,390,780,1280]){
      await page.setViewportSize({width,height:680})
      await expect(preview).toBeVisible()
      expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true)
    }
    const box=(await preview.boundingBox())!
    await page.mouse.click(box.x+30,box.y+30)
    await page.locator('[data-status=Saved]').waitFor()
    const text='First page <b>plain text</b>'
    await page.getByLabel('Document content').fill(text)
    await expect(page.locator('[data-status=Saved]')).toBeVisible()
    await click('Home')
    await expect(preview).toHaveText(text)
    expect((await other.request.get(path+'/preview')).status()).toBe(403)
    await click('List view')
    await page.reload()
    await expect(page.locator('.library-list')).toBeVisible()
    await expect(preview).toHaveCount(0)
    await click('Grid view')
    await expect(preview).toHaveText(text)
  }finally{
    await other.close()
    await page.request.delete(path,{headers})
  }
})
