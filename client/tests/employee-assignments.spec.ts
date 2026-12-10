import { test, expect, type Page } from '@playwright/test'
import { createRequire } from 'node:module'
import { randomUUID } from 'node:crypto'
import { readFileSync } from 'node:fs'

const require = createRequire(import.meta.url)

const { createFixtureSession } = require(
  '../../server/tests/helpers/workspace-fixtures.cjs'
)

const { Client } = require(
  '../../server/node_modules/pg'
)

const { parse } = require(
  '../../server/node_modules/dotenv'
)

const BASE = 'http://localhost:5001/api'
const WEB = 'http://localhost:5174'

test.use({ baseURL: WEB })

test('Employee assignment browser lifecycle', async ({ browser }) => {
  test.setTimeout(180000)

  const env = parse(
    readFileSync('../server/.env.test')
  )

  const url = new URL(env.DATABASE_URL)

  expect(env.NODE_ENV).toBe('test')
  expect(url.pathname).toBe('/clientflow_test_db')
  expect(url.username).toBe('clientflow_test_app')
  expect(['localhost', '127.0.0.1']).toContain(url.hostname)

  const db = new Client({
    connectionString: env.DATABASE_URL
  })

  await db.connect()

  const identity = await db.query(
    'SELECT current_database() AS db, current_user AS usr'
  )

  expect(identity.rows[0].db).toBe('clientflow_test_db')
  expect(identity.rows[0].usr).toBe('clientflow_test_app')

  const fixtures = await createFixtureSession()

  const contexts = []
  const resources = []
  const testErrors: unknown[] = []

  try {
    const admin = await fixtures.createUser('admin')
    const subadmin = await fixtures.createUser('subadmin')
    const employee = await fixtures.createUser('employee')

    for (const account of [admin, subadmin, employee]) {
      await fixtures.verifyEmail(account)
    }

    const workspace = await fixtures.createWorkspace(
      admin,
      'Assignment Browser ' + fixtures.runId
    )

    const subadminId = await fixtures.addMember(
      workspace.id,
      subadmin.id,
      'SUB_ADMIN'
    )

    const employeeId = await fixtures.addMember(
      workspace.id,
      employee.id,
      'USER'
    )

    const clientId = randomUUID()
    const projectId = randomUUID()
    const taskId = randomUUID()

    const projectName = 'Browser Assignment Project'
    const taskName = 'Browser Assignment Task'

    await db.query('BEGIN')

    try {
      await db.query(
        `INSERT INTO "Client"
        (id,name,"ownerId","workspaceId","createdAt","updatedAt")
        VALUES ($1,$2,$3,$4,NOW(),NOW())`,
        [clientId, 'Browser Client', admin.id, workspace.id]
      )

      await db.query(
        `INSERT INTO "Project"
        (id,name,"ownerId","workspaceId","clientId","createdAt","updatedAt")
        VALUES ($1,$2,$3,$4,$5,NOW(),NOW())`,
        [projectId, projectName, admin.id, workspace.id, clientId]
      )

      await db.query(
        `INSERT INTO "Task"
        (id,title,"ownerId","workspaceId","projectId","createdAt","updatedAt")
        VALUES ($1,$2,$3,$4,$5,NOW(),NOW())`,
        [taskId, taskName, admin.id, workspace.id, projectId]
      )

      await db.query('COMMIT')

      resources.push(
        ['Task', taskId, workspace.id, admin.id],
        ['Project', projectId, workspace.id, admin.id],
        ['Client', clientId, workspace.id, admin.id]
      )
    } catch (error) {
      await db.query('ROLLBACK')
      throw error
    }

    async function openAccount(token: string) {
      const context = await browser.newContext()
      contexts.push(context)

      const page = await context.newPage()

      await page.addInitScript(value => {
        sessionStorage.setItem('clientflow_token', value)
      }, token)

      await page.goto(`${WEB}/workspaces`)

      const selector = page.locator('select').filter({
        has: page.locator(`option[value="${workspace.id}"]`)
      }).filter({ visible: true })

      await expect(selector).toHaveCount(1)

      await selector.selectOption(workspace.id)

      await expect(selector).toHaveValue(workspace.id)

      return page
    }

    async function api(
      token: string,
      path: string,
      method = 'GET',
      data?: unknown
    ) {
      const response = await fetch(`${BASE}${path}`, {
        method,
        headers: {
          Authorization: `Bearer ${token}`,
          'X-Workspace-Id': workspace.id,
          'Content-Type': 'application/json'
        },
        body: data === undefined
          ? undefined
          : JSON.stringify(data),
        signal: AbortSignal.timeout(15000)
      })

      return {
        status: response.status,
        body: await response.json()
      }
    }

    async function assignedIds(path: string) {
      const result = await api(admin.token, path)

      expect(result.status).toBe(200)

      return result.body.data
        .map((item: { memberId: string }) => item.memberId)
        .sort()
    }

    async function openDetails(
      page: Page,
      collection: string,
      name: string
    ) {
      await page.goto(`${WEB}/${collection}`)

      await page.getByRole('button', {
        name: `View ${name}`,
        exact: true
      }).click()

      await expect(
        page.getByRole('dialog')
      ).toBeVisible()
    }

    async function toggle(
      page: Page,
      email: string,
      checked: boolean
    ) {
      const search = page.getByRole('searchbox', {
        name: 'Search employees'
      })

      await expect(search).toBeVisible()

      await search.fill(email)

      const checkbox = page.getByRole('checkbox', {
        name: new RegExp(
          email.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
        )
      })

      await expect(checkbox).toHaveCount(1)
      await checkbox.setChecked(checked)
    }

    async function save(page: Page) {
      await page.getByRole('button', {
        name: 'Save assignments',
        exact: true
      }).click()

      await expect(
        page.getByText(
          'Assignments updated successfully.',
          { exact: true }
        )
      ).toBeVisible()
    }

    const adminPage = await openAccount(admin.token)

    const targets = [
      {
        collection: 'projects',
        name: projectName,
        id: projectId
      },
      {
        collection: 'tasks',
        name: taskName,
        id: taskId
      }
    ]

    // 24.61: Admin assignment

    for (const target of targets) {
      await openDetails(
        adminPage,
        target.collection,
        target.name
      )

      await toggle(adminPage, subadmin.email, true)
      await toggle(adminPage, employee.email, true)

      await save(adminPage)

      const path =
        `/${target.collection}/${target.id}/assignments`

      await expect.poll(
        () => assignedIds(path)
      ).toEqual([employeeId, subadminId].sort())

      console.log(
        `PASS: Admin assigned ${target.collection}`
      )
    }

    // 24.62: Scoped Sub Admin assignment

    const subadminPage = await openAccount(subadmin.token)

    for (const target of targets) {
      await openDetails(
        subadminPage,
        target.collection,
        target.name
      )

      await expect(
        subadminPage.getByText(
          'Protected assignments',
          { exact: true }
        )
      ).toBeVisible()

      await expect(
        subadminPage.getByRole('checkbox', {
          name: new RegExp(subadmin.email)
        })
      ).toHaveCount(0)

      const path =
        `/${target.collection}/${target.id}/assignments`

      await toggle(subadminPage, employee.email, false)
      await save(subadminPage)

      await expect.poll(
        () => assignedIds(path)
      ).toEqual([subadminId])

      await toggle(subadminPage, employee.email, true)
      await save(subadminPage)

      await expect.poll(
        () => assignedIds(path)
      ).toEqual([employeeId, subadminId].sort())

      console.log(
        `PASS: Scoped ${target.collection} management`
      )
    }

    // 24.63: Employee access and task status

    const employeePage = await openAccount(employee.token)

    for (const target of targets) {
      await openDetails(
        employeePage,
        target.collection,
        target.name
      )

      await expect(
        employeePage.getByRole('heading', {
          name: 'Employee assignments'
        })
      ).toHaveCount(0)

      await expect(
        employeePage.getByRole('button', {
          name: `Edit ${target.name}`,
          exact: true
        })
      ).toHaveCount(0)

      await expect(
        employeePage.getByRole('button', {
          name: `Delete ${target.name}`,
          exact: true
        })
      ).toHaveCount(0)
    }

    const status = employeePage.getByLabel(
      'Update task status',
      { exact: true }
    )

    await expect(status).toBeVisible()

    await status.selectOption('IN_PROGRESS')

    await employeePage.getByRole('button', {
      name: 'Save status',
      exact: true
    }).click()

    await expect.poll(async () => {
      const result = await api(
        employee.token,
        `/tasks/${taskId}`
      )

      expect(result.status).toBe(200)

      return result.body.data.status
    }).toBe('IN_PROGRESS')

    console.log('PASS: Employee status update persisted')

    const unauthorized = await api(
      employee.token,
      `/tasks/${taskId}`,
      'PATCH',
      { title: 'Unauthorized title' }
    )

    expect(unauthorized.status).toBe(403)

    console.log('PASS: Unauthorized task edit blocked')

    // 24.64: Access revocation

    for (const target of targets) {
      await openDetails(
        adminPage,
        target.collection,
        target.name
      )

      await toggle(adminPage, employee.email, false)
      await save(adminPage)

      const path =
        `/${target.collection}/${target.id}/assignments`

      await expect.poll(
        () => assignedIds(path)
      ).toEqual([subadminId])

      const denied = await api(
        employee.token,
        `/${target.collection}/${target.id}`
      )

      expect(denied.status).toBe(404)

      await employeePage.goto(
        `${WEB}/${target.collection}`
      )

      await expect(
        employeePage.getByRole('heading', {
          name: target.collection === 'projects'
            ? 'Projects'
            : 'Task Management',
          exact: true
        })
      ).toBeVisible()

      await expect(
        employeePage.getByRole('heading', {
          name: `No ${target.collection} found`,
          exact: true
        })
      ).toBeVisible()

      await expect(
        employeePage.getByRole('button', {
          name: `View ${target.name}`,
          exact: true
        })
      ).toHaveCount(0)

      console.log(
        `PASS: ${target.collection} access revoked`
      )
    }

    // A second manager saves after this editor has loaded its snapshot.
    await openDetails(adminPage, 'projects', projectName)
    await toggle(adminPage, employee.email, true)
    const assignmentPath = '/projects/' + projectId + '/assignments'
    const snapshot = await api(admin.token, assignmentPath)
    expect(snapshot.status).toBe(200)
    expect((await api(admin.token, assignmentPath, 'PUT', {
      memberIds: [], expectedRevision: snapshot.body.revision
    })).status).toBe(200)
    await adminPage.getByRole('button', { name: 'Save assignments' }).click()
    await expect(adminPage.getByRole('alert')).toContainText('Refresh assignments')
    expect(await assignedIds(assignmentPath)).toEqual([])
    adminPage.once('dialog', dialog => dialog.accept())
    await adminPage.getByRole('button', { name: 'Refresh assignments' }).click()
    await expect(adminPage.getByRole('searchbox', { name: 'Search employees' })).toBeVisible()
    await expect(adminPage.getByRole('button', { name: 'Save assignments' })).toBeDisabled()

    console.log('ALL ASSIGNMENT BROWSER CHECKS PASSED')

  } catch (error) {
    testErrors.push(error)
  }

  try {
    const results = await Promise.allSettled(
      contexts.map(context => context.close())
    )

    for (const result of results) {
      if (result.status === 'rejected') {
        testErrors.push(result.reason)
      }
    }
  } catch (error) {
    testErrors.push(error)
  }

  try {
    await db.query('BEGIN')

    try {
      for (const [table, id, workspaceId, ownerId] of resources) {
        const result = await db.query(
          `DELETE FROM "${table}"
           WHERE id=$1 AND "workspaceId"=$2 AND "ownerId"=$3
           RETURNING id`,
          [id, workspaceId, ownerId]
        )

        expect(result.rowCount).toBe(1)
      }

      await db.query('COMMIT')
    } catch (error) {
      await db.query('ROLLBACK')
      throw error
    }

    await fixtures.cleanup()

    console.log('PASS: Browser fixtures cleaned')
  } catch (error) {
    testErrors.push(error)
  } finally {
    try {
      await db.end()
    } catch (error) {
      testErrors.push(error)
    }
  }

  if (testErrors.length === 1) {
    throw testErrors[0]
  }

  if (testErrors.length > 1) {
    throw new AggregateError(
      testErrors,
      'Browser test or fixture cleanup failed'
    )
  }
})