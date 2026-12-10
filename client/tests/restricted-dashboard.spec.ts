import { test, expect } from './helpers/isolated-test'

test('Contact permissions and dashboard financial visibility follow workspace and role', async ({ page, request, fixtures }) => {
  const actor = await fixtures.createUser('contact-browser')
  const owner = await fixtures.createUser('contact-owner')
  await fixtures.verifyEmail(actor)
  const full = await fixtures.createWorkspace(actor, 'Admin workspace')
  const limited = await fixtures.createWorkspace(owner, 'Restricted workspace')
  const memberId = await fixtures.addMember(limited.id, actor.id, 'SUB_ADMIN')
  const base = 'http://localhost:5001/api'
  const web = 'http://localhost:5174'
  const headers = (token: string, id: string) => ({
    Authorization: 'Bearer ' + token, 'X-Workspace-Id': id
  })
  const records: { path: string; token: string; workspace: string }[] = []
  async function create(collection: string, workspace: string, token: string, name: string, cleanupToken: string) {
    const response = await request.post(base + '/' + collection, {
      headers: headers(token, workspace), data: { name }
    })
    expect(response.status()).toBe(201)
    records.push({ path: '/' + collection + '/' + (await response.json()).data.id, token: cleanupToken, workspace })
  }
  try {
    for (const collection of ['leads', 'clients']) {
      await create(collection, full.id, actor.token, 'Admin example', actor.token)
      await create(collection, limited.id, actor.token, 'Owned example', owner.token)
      await create(collection, limited.id, owner.token, 'Hidden example', owner.token)
    }
    const ownedLead = records.find(record => record.workspace === limited.id && record.path.startsWith('/leads/'))
    if (!ownedLead) throw new Error('Missing restricted lead fixture')
    expect((await request.patch(base + ownedLead.path, {
      headers: headers(owner.token, limited.id), data: { value: 97351 }
    })).status()).toBe(200)
    await page.addInitScript(({ token }) => {
      sessionStorage.setItem('clientflow_token', token)
    }, { token: actor.token })
    await page.goto(web + '/dashboard')
    const selector = page.locator('select:visible').filter({ has: page.locator('option[value="' + full.id + '"]') })
    await selector.selectOption(full.id)
    await expect(page.getByText('Open Pipeline Value', { exact: true })).toBeVisible()
    for (const collection of ['leads', 'clients']) {
      await page.goto(web + '/' + collection)
      await expect(page.getByRole('button', { name: 'Delete Admin example' })).toBeVisible()
    }
    await selector.selectOption(limited.id)
    for (const collection of ['leads', 'clients']) {
      await page.goto(web + '/' + collection)
      await expect(page.getByRole('button', { name: 'Edit Owned example' })).toBeVisible()
      await expect(page.getByText('Hidden example', { exact: true })).toHaveCount(0)
      await expect(page.getByRole('button', { name: 'Delete Owned example' })).toHaveCount(0)
    }
    async function restrictedDashboard() {
      await expect(page.getByRole('heading', { name: 'Recent Projects', exact: true })).toBeVisible()
      await expect(page.locator('main')).not.toContainText(/97,?351/)
      for (const title of ['Open Pipeline Value', 'Won Lead Value', 'Project Budget', 'Value']) {
        await expect(page.getByText(title, { exact: true })).toHaveCount(0)
      }
    }
    await page.goto(web + '/dashboard')
    await restrictedDashboard()
    await expect(page.getByText('Owned example', { exact: true })).toBeVisible()
    await expect(page.getByText('Hidden example', { exact: true })).toHaveCount(0)
    await page.goto(web + '/leads')
    await expect(page.getByRole('button', { name: 'Edit Owned example' })).toBeVisible()
    const change = await request.patch(base + '/workspaces/' + limited.id + '/members/' + memberId + '/role', {
      headers: headers(owner.token, limited.id), data: { role: 'USER' }
    })
    expect(change.status()).toBe(200)
    await page.evaluate(() => window.dispatchEvent(new Event('focus')))
    await expect(page).toHaveURL(web + '/dashboard')
    for (const collection of ['leads', 'clients']) {
      await expect(page.locator('nav a[href="/' + collection + '"]')).toHaveCount(0)
      await page.goto(web + '/' + collection)
      await expect(page).toHaveURL(web + '/dashboard')
    }
    await restrictedDashboard()
    await expect(page.getByText('Owned example', { exact: true })).toHaveCount(0)
    await selector.selectOption(full.id)
    await expect(page.getByText('Project Budget', { exact: true })).toBeVisible()
    await expect(page.getByText('Admin example', { exact: true })).toBeVisible()
  } finally {
    for (const record of records.reverse()) {
      expect((await request.delete(base + record.path, { headers: headers(record.token, record.workspace) })).status()).toBe(200)
    }
  }
})
