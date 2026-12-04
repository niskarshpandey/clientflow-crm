import { test, expect } from '@playwright/test'
import { createRequire } from 'node:module'
import { resolve } from 'node:path'

type Account = {
  id: string
  email: string
  token: string
}

type FixtureSession = {
  runId: string
  createUser: (label: string) => Promise<Account>
  expectWorkspace: (account: Account, name: string) => void
  trackWorkspace: (
    account: Account,
    workspaceId: string,
    name: string
  ) => Promise<void>
  createWorkspace: (
    account: Account,
    name: string
  ) => Promise<{ id: string; name: string }>
  addMember: (
    workspaceId: string,
    userId: string,
    role: 'SUB_ADMIN' | 'USER'
  ) => Promise<string>
  cleanup: () => Promise<void>
}

const require = createRequire(
  resolve(process.cwd(), 'package.json')
)

const { createFixtureSession } = require(
  '../server/tests/helpers/workspace-fixtures.cjs'
) as {
  createFixtureSession: () => Promise<FixtureSession>
}


test('Multi-workspace browser isolation and persistence', async ({
  page,
  request
}) => {
  test.setTimeout(120000)

  const api = 'http://localhost:5001/api'
  const frontend = 'http://localhost:5174'

  const fixtures = await createFixtureSession()

  const records: {
    path: string
    id: string
    workspaceId: string
  }[] = []

  const browserErrors: string[] = []

  let token = ''

  page.on('pageerror', error => {
    browserErrors.push('Runtime: ' + error.message)
  })

  page.on('console', message => {
    if (message.type() === 'error') {
      browserErrors.push('Console: ' + message.text())
    }
  })

  const headers = (workspaceId?: string) => ({
    Authorization: `Bearer ${token}`,
    ...(workspaceId
      ? { 'X-Workspace-Id': workspaceId }
      : {})
  })

  async function createRecord(
    path: string,
    workspaceId: string,
    data: Record<string, unknown>
  ) {
    const response = await request.post(`${api}/${path}`, {
      headers: headers(workspaceId),
      data
    })

    expect(response.status(), await response.text()).toBe(201)

    const record = (await response.json()).data

    records.push({
      path,
      id: record.id,
      workspaceId
    })

    return record
  }

  try {
    const account = await fixtures.createUser('switching')
    token = account.token

    const list = await request.get(`${api}/workspaces`, {
      headers: headers()
    })

    expect(list.status()).toBe(200)

    const items = (await list.json()).data.items

    expect(items).toHaveLength(1)

    const personal = items[0]

    fixtures.expectWorkspace(
      account,
      'Business Isolation Workspace'
    )

    const created = await request.post(`${api}/workspaces`, {
      headers: headers(),
      data: { name: 'Business Isolation Workspace' }
    })

    expect(created.status()).toBe(201)

    const business = (await created.json()).data

    await fixtures.trackWorkspace(
      account,
      business.id,
      'Business Isolation Workspace'
    )

    expect(personal.id).not.toBe(business.id)

    for (const [workspace, label] of [
      [personal, 'Personal'],
      [business, 'Business']
    ] as const) {
      await createRecord('leads', workspace.id, {
        name: `${label} Isolation Lead`
      })

      const client = await createRecord(
        'clients', workspace.id,
        { name: `${label} Isolation Client` }
      )

      const project = await createRecord(
        'projects', workspace.id,
        {
          name: `${label} Isolation Project`,
          clientId: client.id
        }
      )

      await createRecord('tasks', workspace.id, {
        title: `${label} Isolation Task`,
        projectId: project.id
      })
    }

    console.log('PASS: Independent workspace fixtures created')

    await page.addInitScript(({ token }) => {
      sessionStorage.setItem('clientflow_token', token)
    }, { token })

    await page.goto(`${frontend}/leads`)

    const switcher = page.getByRole('combobox', {
      name: 'Switch workspace',
      exact: true
    })

    await expect(switcher).toHaveValue(personal.id)

    await expect(
      page.getByText('Personal Isolation Lead', { exact: true })
    ).toBeVisible()

    await expect(
      page.getByText('Business Isolation Lead', { exact: true })
    ).toHaveCount(0)

    console.log('PASS: Personal workspace selected by default')

    await switcher.selectOption(business.id)

    await expect(switcher).toHaveValue(business.id)

    await expect(
      page.getByText('Business Isolation Lead', { exact: true })
    ).toBeVisible()

    await expect(
      page.getByText('Personal Isolation Lead', { exact: true })
    ).toHaveCount(0)

    console.log('PASS: Workspace switching isolates leads')

    for (const [path, label] of [
      ['clients', 'Client'],
      ['projects', 'Project'],
      ['tasks', 'Task']
    ]) {
      await page.goto(`${frontend}/${path}`)

      await expect(switcher).toHaveValue(business.id)

      await expect(
        page.getByText(
          `Business Isolation ${label}`,
          { exact: true }
        ).first()
      ).toBeVisible()

      await expect(
        page.getByText(
          `Personal Isolation ${label}`,
          { exact: true }
        )
      ).toHaveCount(0)

      console.log(`PASS: Business workspace isolates ${path}`)
    }

    await page.reload()

    await expect(switcher).toHaveValue(business.id)

    await expect(
      page.getByText('Business Isolation Task', { exact: true })
    ).toBeVisible()

    console.log('PASS: Workspace selection survives reload')

    await page.getByRole('button', {
      name: 'Global search',
      exact: true
    }).click()

    const dialog = page.getByRole('dialog', {
      name: 'Global search'
    })

    const search = dialog.getByLabel('Search workspace')

    await search.fill('Business Isolation')

    for (const label of ['Lead', 'Client', 'Project', 'Task']) {
      await expect(
        dialog.getByText(
          `Business Isolation ${label}`,
          { exact: true }
        )
      ).toBeVisible()
    }

    await search.fill('Personal Isolation')

    await expect(
      dialog.getByText('No matching records found.')
    ).toBeVisible()

    await page.keyboard.press('Escape')

    console.log('PASS: Global search respects active workspace')

    await switcher.selectOption(personal.id)

    await expect(switcher).toHaveValue(personal.id)

    await expect(
      page.getByText('Personal Isolation Task', { exact: true })
    ).toBeVisible()

    await expect(
      page.getByText('Business Isolation Task', { exact: true })
    ).toHaveCount(0)

    console.log('PASS: Switching back restores personal data')

    expect(browserErrors).toEqual([])

    console.log('ALL WORKSPACE SWITCHING CHECKS PASSED')

  } finally {
    try {
    const cleanupErrors: string[] = []

    for (const record of records.reverse()) {
      try {
        const response = await request.delete(
          `${api}/${record.path}/${record.id}`,
          { headers: headers(record.workspaceId) }
        )

        if (![200, 204, 404].includes(response.status())) {
          cleanupErrors.push(
            `${record.path}: ${response.status()}`
          )
        }
      } catch (error) {
        cleanupErrors.push(String(error))
      }
    }

    expect(cleanupErrors).toEqual([])

    console.log('PASS: Workspace switching CRM records cleaned')
    } finally {
      await fixtures.cleanup()
    }
  }
})
