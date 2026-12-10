import { test, expect } from './helpers/isolated-test'

test('Activity history renders live data, handles stale responses, and follows workspace access on mobile', async ({page,request,fixtures}) => {
  page.setDefaultTimeout(8000)
  const actor = await fixtures.createUser('timeline-browser')
  const owner = await fixtures.createUser('timeline-owner')
  await fixtures.verifyEmail(actor)
  const full = await fixtures.createWorkspace(actor,'Timeline admin')
  const limited = await fixtures.createWorkspace(owner,'Timeline employee')
  await fixtures.addMember(limited.id,actor.id,'USER')
  const headers = { Authorization:'Bearer '+actor.token,'X-Workspace-Id':full.id }
  const base = 'http://localhost:5001/api'
  const ids: string[] = []
  try {
    for (let i=0;i<6;i++) {
      const res=await request.post(base+'/leads',{headers,data:{name:'Timeline Lead'}})
      expect(res.status()).toBe(201)
      ids.push((await res.json()).data.id)
    }
    await page.addInitScript(token => sessionStorage.setItem('clientflow_token',token),actor.token)
    await page.goto('http://localhost:5174/workspaces')
    const selector=page.locator('select:visible').filter({has:page.locator('option[value="'+full.id+'"]')})
    await selector.selectOption(full.id)
    await page.getByRole('link',{name:'Activity History',exact:true}).click()
    await expect(page.getByRole('heading',{name:'Activity History',exact:true})).toBeVisible()
    const list=page.getByRole('region',{name:'Activity results'})
    await expect(list.getByRole('listitem')).toHaveCount(7)
    await expect(list.getByText('#'+ids[0].slice(0,8),{exact:true})).toBeVisible()
    await page.getByLabel('Events per page').selectOption('5')
    await page.getByRole('button',{name:'Apply filters'}).click()
    await expect(list.getByRole('listitem')).toHaveCount(5)
    await page.getByRole('button',{name:'Next',exact:true}).click()
    await expect(list.getByRole('listitem')).toHaveCount(2)
    await page.getByRole('button',{name:'Previous',exact:true}).click()
    await expect(list.getByRole('listitem')).toHaveCount(5)

    let release!: () => void
    const held = new Promise<void>(resolve => { release = resolve })
    const pattern='**/api/activity?**'
    await page.route(pattern,async route => {
      if(new URL(route.request().url()).searchParams.get('action')==='DELETED'){
        await held
      }
      await route.continue().catch(()=>{})
    })
    try {
      await page.getByRole('combobox',{name:'Action',exact:true}).selectOption('DELETED')
      const started=page.waitForRequest(req=>req.url().includes('action=DELETED'))
      await page.getByRole('button',{name:'Apply filters'}).click()
      await started
      await expect(page.getByText('Loading activity',{exact:true})).toBeAttached()
      await page.getByRole('combobox',{name:'Action',exact:true}).selectOption('CREATED')
      await page.getByLabel('Resource ID').fill(ids[0].slice(0,8))
      await page.getByRole('button',{name:'Apply filters'}).click()
      await expect(list.getByRole('listitem')).toHaveCount(1)
    } finally { release() }
    await page.unroute(pattern)
    await expect(list.getByText('#'+ids[0].slice(0,8),{exact:true})).toBeVisible()
    await page.getByRole('button',{name:'Reset',exact:true}).click()
    await expect(list.getByRole('listitem')).toHaveCount(7)

    await page.route(pattern,route=>route.fulfill({status:503,json:{message:'Activity temporarily unavailable'}}),{times:1})
    await page.getByRole('button',{name:'Refresh',exact:true}).click()
    await expect(page.getByRole('alert')).toContainText('Activity temporarily unavailable')
    await expect(list).toHaveCount(0)
    await page.getByRole('button',{name:'Retry',exact:true}).click()
    await expect(list.getByRole('listitem')).toHaveCount(7)
    await selector.selectOption(limited.id)
    await expect(page.getByText('No activity found')).toBeVisible()
    await expect(page.getByLabel('Actor ID',{exact:true})).toHaveCount(0)
    await expect(list.getByRole('listitem')).toHaveCount(0)
    await page.setViewportSize({width:390,height:844})
    await expect(page.getByRole('heading',{name:'Activity History',exact:true})).toBeVisible()
    expect(await page.evaluate(()=>document.documentElement.scrollWidth<=window.innerWidth)).toBe(true)
    await page.getByRole('button',{name:'Open navigation'}).click()
    await expect(page.getByRole('dialog').getByRole('link',{name:'Activity History'})).toBeVisible()
  } finally {
    for (const id of ids) expect((await request.delete(base+'/leads/'+id,{headers})).status()).toBe(200)
  }
})
