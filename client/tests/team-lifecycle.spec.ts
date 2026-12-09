import { test, expect } from '@playwright/test'
import { createRequire } from 'node:module'

const require = createRequire(import.meta.url)

const { createFixtureSession } = require(
  '../../server/tests/helpers/workspace-fixtures.cjs'
)

const BASE = 'http://localhost:5001/api'

test.use({ baseURL: 'http://localhost:5174' })

test('Authenticated employee and team lifecycle', async ({ browser }) => {
  test.setTimeout(120000)

  const fixtures = await createFixtureSession()
  const adminContext = await browser.newContext()
  const employeeContext = await browser.newContext()

  try {
    const admin = await fixtures.createUser('admin')
    const employee = await fixtures.createUser('employee')

    await fixtures.verifyEmail(admin)
    await fixtures.verifyEmail(employee)

    const workspaceName = 'Team Lifecycle ' + fixtures.runId

    const workspace = await fixtures.createWorkspace(
      admin,
      workspaceName
    )

    const invitation = await fixtures.createInvitation(
      admin,
      workspace.id,
      employee,
      'USER'
    )

    expect(invitation.status).toBe(201)

    const invitationToken =
      invitation.body.data?.token ??
      invitation.body.token

    expect(invitationToken).toMatch(/^[a-f0-9]{64}$/)

    const employeePage = await employeeContext.newPage()
    const adminPage = await adminContext.newPage()

    await employeePage.addInitScript((token) => {
      sessionStorage.setItem('clientflow_token', token)
    }, employee.token)

    await adminPage.addInitScript((token) => {
      sessionStorage.setItem('clientflow_token', token)
    }, admin.token)

    async function membership() {
      const response = await fetch(
        `${BASE}/workspaces/${workspace.id}`,
        {
          headers: {
            Authorization: `Bearer ${employee.token}`
          },
          signal: AbortSignal.timeout(15000)
        }
      )

      const body = await response.json()

      return {
        status: response.status,
        role: body.data?.role
      }
    }

    expect((await membership()).status).toBe(404)

    await employeePage.goto(
      `http://localhost:5174/accept-invitation#token=${invitationToken}`
    )

    await expect(employeePage).toHaveURL(
      /\/accept-invitation$/
    )

    await expect(
      employeePage.getByRole('button', {
        name: /^accept invitation$/i
      })
    ).toBeVisible()

    expect((await membership()).status).toBe(404)

    await employeePage.getByRole('button', {
      name: /^accept invitation$/i
    }).click()

    await expect.poll(membership).toEqual({
      status: 200,
      role: 'USER'
    })

    await expect.poll(async () => {
      return employeePage.evaluate(() =>
        sessionStorage.getItem(
          'clientflow_pending_invitation_v1'
        )
      )
    }).toBeNull()

    console.log('PASS: Authenticated invitation accepted')
    console.log('PASS: Invitation token cleared')

    await adminPage.goto(
      'http://localhost:5174/workspaces'
    )


    const workspaceSelector = adminPage.locator('select').filter({
      has: adminPage.locator('option').filter({
        hasText: workspaceName
      })
    }).filter({ visible: true })

    await expect(workspaceSelector).toHaveCount(1)

    await workspaceSelector.selectOption(
      { value: workspace.id },
      { timeout: 10000 }
    )

    await expect(workspaceSelector).toHaveValue(workspace.id)

    console.log('PASS: Business workspace selected')

    await adminPage.goto(
      'http://localhost:5174/team'
    )

    await expect(
      adminPage.getByText(
        `Manage members and access in ${workspaceName}.`,
        { exact: true }
      )
    ).toBeVisible()

    const employeeRow = adminPage.getByRole('row').filter({
      hasText: employee.email
    })

    await expect(employeeRow).toBeVisible()

    console.log('PASS: Employee appears in team directory')

    adminPage.on('dialog', dialog => dialog.accept())

    const role = employeeRow.getByRole('combobox')

    await expect(role).toHaveValue('USER')

    await role.selectOption('SUB_ADMIN')

    await expect.poll(membership).toEqual({
      status: 200,
      role: 'SUB_ADMIN'
    })

    await expect(role).toHaveValue('SUB_ADMIN')

    console.log('PASS: Employee promoted')

    await role.selectOption('USER')

    await expect.poll(membership).toEqual({
      status: 200,
      role: 'USER'
    })

    await expect(role).toHaveValue('USER')

    console.log('PASS: Employee demoted')

    await employeeRow.getByRole('button', {
      name: /^remove/i
    }).click()

    await expect.poll(async () => {
      return (await membership()).status
    }).toBe(404)

    await expect(employeeRow).toHaveCount(0)

    console.log('PASS: Employee removed')
    console.log('PASS: Workspace access revoked')

  } finally {
    try {
      await Promise.all([
        adminContext.close(),
        employeeContext.close()
      ])
    } finally {
      await fixtures.cleanup()
    }
  }
})
