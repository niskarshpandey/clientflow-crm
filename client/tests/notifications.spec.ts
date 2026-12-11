import { test, expect } from './helpers/isolated-test'

test('Private bell, preferences, stale responses and mobile inbox', async ({ page, request, fixtures }) => {
  page.setDefaultTimeout(8000)
  const actor = await fixtures.createUser('inbox-browser')
  const admin = await fixtures.createUser('inbox-owner')
  await fixtures.verifyEmail(actor)
  const ws = await fixtures.createWorkspace(admin, 'Notifications team')
  const empty = await fixtures.createWorkspace(actor, 'Other team')
  const member = await fixtures.addMember(ws.id, actor.id, 'USER')
  const res = await request.patch('http://localhost:5001/api/workspaces/' + ws.id + '/members/' + member + '/role', {
    headers: { Authorization: 'Bearer ' + admin.token, 'X-Workspace-Id': ws.id }, data: { role: 'SUB_ADMIN' }
  })
  expect(res.status()).toBe(200)
  await page.addInitScript(token => sessionStorage.setItem('clientflow_token', token), actor.token)
  await page.goto('http://localhost:5174/workspaces')
  const selector = page.getByRole('combobox', { name: 'Switch workspace' })
  await selector.selectOption(ws.id)
  const bell = page.getByRole('button', { name: 'Notifications', exact: true })
  await expect(bell).toHaveText('1')
  await bell.click()
  const recent = page.getByRole('region', { name: 'Recent notifications' })
  await expect(recent.getByText('Your workspace role changed')).toBeVisible()
  await recent.getByText('View all notifications').click()
  const inbox = page.getByRole('region', { name: 'Inbox' })
  await inbox.getByText('Mark all as read').click()
  await expect(inbox.getByText('0 unread')).toBeVisible()
  await inbox.getByText('Mark unread').click()
  await expect(bell).toHaveText('1')
  await page.getByText('Notification preferences').click()
  await page.getByLabel('Assignments', { exact: true }).uncheck()
  await page.getByText('Save preferences').click()
  await expect(page.getByText('Preferences saved.')).toBeVisible()
  const route = '**/api/notifications?limit=10**'
  await page.route(route, r => r.fulfill({ status: 503, json: {} }), { times: 1 })
  await inbox.getByText('Refresh inbox').click()
  await expect(inbox.getByRole('alert')).toBeVisible()
  await inbox.getByText('Retry').click()
  await expect(inbox.getByText('Your workspace role changed')).toBeVisible()
  let release!: () => void
  const held = new Promise<void>(resolve => { release = resolve })
  await page.route(route, async r => {
    const response = await r.fetch()
    await held
    await r.fulfill({ response }).catch(() => {})
  }, { times: 1 })
  try {
    const started = page.waitForRequest(r => r.url().includes('limit=10&page=1&unread=true'))
    await inbox.getByRole('button', { name: 'Unread', exact: true }).click()
    await started
    await expect(inbox.getByText('Loading notifications…')).toBeVisible()
    await selector.selectOption(empty.id)
    await expect(inbox.getByText('No notifications here')).toBeVisible()
  } finally { release() }
  await page.setViewportSize({ width: 390, height: 844 })
  await bell.click()
  await expect(recent.getByText('No notifications here')).toBeVisible()
  await page.keyboard.press('Escape')
  await expect(recent).toHaveCount(0)
  await expect(page.getByText('Your workspace role changed')).toHaveCount(0)
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true)
})
