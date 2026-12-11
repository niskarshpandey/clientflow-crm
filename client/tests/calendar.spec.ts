import { execFileSync } from 'node:child_process'
import { test, expect } from './helpers/isolated-test'

test('Assigned deadlines, reminders, navigation, error recovery and mobile calendar', async ({ page, fixtures, request }) => {
  page.setDefaultTimeout(10000)
  const owner = await fixtures.createUser('calendar-owner')
  const actor = await fixtures.createUser('calendar-user')
  await fixtures.verifyEmail(actor)
  const ws = await fixtures.createWorkspace(owner, 'Calendar test ' + owner.id)
  const other = await fixtures.createWorkspace(actor, 'Empty calendar')
  const member = await fixtures.addMember(ws.id, actor.id, 'USER')
  const base = 'http://localhost:5001/api/'
  const headers = { Authorization: 'Bearer ' + owner.token, 'X-Workspace-Id': ws.id }
  const paths: string[] = []
  async function create(kind: string, data: object) {
    const response = await request.post(base + kind, { headers, data })
    expect(response.status()).toBe(201)
    const id: string = (await response.json()).data.id
    paths.push(base + kind + '/' + id)
    return id
  }
  try {
    const clientId = await create('clients', { name: 'Private contact' })
    const dueDate = new Date().toISOString()
    const projectId = await create('projects', { name: 'Unassigned launch', clientId, dueDate })
    const taskId = await create('tasks', { title: 'Confirm delivery', priority: 'HIGH', projectId, dueDate })
    const assignments = base + 'tasks/' + taskId + '/assignments'
    const revision = (await (await request.get(assignments, { headers })).json()).revision
    expect((await request.put(assignments, { headers, data: { memberIds: [member], expectedRevision: revision } })).status()).toBe(200)
    execFileSync(process.execPath, ['tests/helpers/scan-deadlines.cjs', ws.id, owner.id], { cwd: '../server' })
    await page.addInitScript(token => sessionStorage.setItem('clientflow_token', token), actor.token)
    await page.goto('http://localhost:5174/workspaces')
    const selector = page.getByRole('combobox', { name: 'Switch workspace' })
    await selector.selectOption(ws.id)
    const bell = page.getByRole('button', { name: 'Notifications', exact: true })
    await expect(bell).toHaveText('2')
    await bell.click()
    await page.getByText('Task due soon').click()
    await expect(page.getByRole('dialog', { name: 'Confirm delivery' })).toBeVisible()
    await page.getByLabel('Close task details').click()
    await page.getByRole('link', { name: 'Calendar', exact: true }).click()
    const grid = page.getByRole('region', { name: 'Calendar grid' })
    await expect(grid.getByRole('button')).toHaveCount(42)
    await expect(grid.getByText('Confirm delivery')).toBeVisible()
    await expect(page.getByText('Unassigned launch')).toHaveCount(0)
    await page.getByRole('button', { name: 'Week', exact: true }).click()
    await expect(grid.getByRole('button')).toHaveCount(7)
    await page.getByRole('button', { name: 'Next period' }).click()
    await expect(page.getByText('No matching deadlines.')).toBeVisible()
    await page.getByRole('button', { name: 'Today', exact: true }).click()
    await expect(grid.getByText('Confirm delivery')).toBeVisible()
    await page.getByRole('button', { name: 'Agenda' }).click()
    const overview = page.getByRole('region', { name: 'Deadline overview' })
    await expect(overview.getByText('Confirm delivery')).toBeVisible()
    await page.getByLabel('Priority', { exact: true }).selectOption('LOW')
    await expect(overview.getByText('No matching deadlines.')).toBeVisible()
    const pattern = '**/api/calendar?**'
    await page.route(pattern, route => route.fulfill({ status: 503, json: {} }), { times: 1 })
    await page.getByText('Reset filters').click()
    await expect(page.getByRole('alert')).toContainText('Unable to load deadlines')
    await page.getByText('Retry', { exact: true }).click()
    await expect(overview.getByText('Confirm delivery')).toBeVisible()
    let release!: () => void
    const held = new Promise<void>(resolve => { release = resolve })
    await page.route(pattern, async route => {
      const response = await route.fetch()
      await held
      await route.fulfill({ response }).catch(() => {})
    }, { times: 1 })
    try {
      const started = page.waitForRequest(r => r.url().includes('kind=task'))
      await page.getByLabel('Resource', { exact: true }).selectOption('task')
      await started
      await expect(page.getByText('Loading calendar…')).toBeVisible()
      await selector.selectOption(other.id)
      await expect(page.getByText('No matching deadlines.')).toBeVisible()
    } finally { release() }
    await page.setViewportSize({ width: 390, height: 844 })
    await expect(grid.getByRole('button')).toHaveCount(42)
    await expect(page.getByText('Confirm delivery')).toHaveCount(0)
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true)
  } finally {
    for (const path of paths.reverse()) expect((await request.delete(path, { headers })).status()).toBe(200)
  }
})
