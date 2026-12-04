import { test, expect } from '@playwright/test'
import { randomUUID } from 'node:crypto'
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


const api = 'http://localhost:5001/api'
const frontend = 'http://localhost:5174'

test('Unauthenticated workspace access is blocked', async ({ page }) => {
  await page.goto(`${frontend}/workspaces`)

  await expect(page).toHaveURL(/\/login(?:\?|$)/)

  console.log('PASS: Protected workspace route')
})

test('Workspace management browser workflow', async ({
  page,
  request,
}) => {
  const fixtures = await createFixtureSession()

  try {

  const originalName = `Business ${randomUUID().slice(0, 8)}`
  const updatedName = `${originalName} Updated`

  const browserErrors: string[] = []

  page.on('pageerror', error => {
    browserErrors.push(`Runtime: ${error.message}`)
  })

  page.on('console', message => {
    if (message.type() === 'error') {
      browserErrors.push(`Console: ${message.text()}`)
    }
  })

  const account = await fixtures.createUser('management')

  fixtures.expectWorkspace(account, originalName)
  const token = account.token

  const headers = {
    Authorization: `Bearer ${token}`,
  }

  const list = await request.get(`${api}/workspaces`, {
    headers,
  })

  expect(list.status()).toBe(200)

  const initialItems = (await list.json()).data.items

  expect(initialItems).toHaveLength(1)

  const personal = initialItems[0]

  await page.addInitScript(({ token }) => {
    sessionStorage.setItem('clientflow_token', token)
  }, { token })

  await page.goto(`${frontend}/workspaces`)

  await expect(
    page.getByRole('heading', {
      name: 'Workspaces',
      exact: true,
    })
  ).toBeVisible()

  const personalCard = page.locator('article').filter({
    has: page.getByRole('heading', {
      name: personal.name,
      exact: true,
    }),
  })

  await expect(personalCard).toBeVisible()

  await expect(
    personalCard.getByText('Active', { exact: true })
  ).toBeVisible()

  console.log('PASS: Personal workspace loaded')

  const createButton = page.getByRole('button', {
    name: 'Create workspace',
    exact: true,
  })

  await createButton.click()

  const editor = page.getByRole('region', {
    name: 'Create a new workspace',
  })

  const nameInput = editor.getByLabel('Workspace name')

  await nameInput.fill('123')

  await editor.getByRole('button', {
    name: 'Create workspace',
    exact: true,
  }).click()

  await expect(
    editor.getByRole('alert')
  ).toHaveText('Workspace name must contain a letter.')

  const afterInvalid = await request.get(`${api}/workspaces`, {
    headers,
  })

  expect(afterInvalid.status()).toBe(200)

  expect(
    (await afterInvalid.json()).data.items
  ).toHaveLength(1)

  console.log('PASS: Invalid workspace name rejected')

  await editor.getByRole('button', {
    name: 'Cancel',
    exact: true,
  }).click()

  await expect(editor).toHaveCount(0)

  console.log('PASS: Workspace form cancellation')

  await createButton.click()

  await nameInput.fill(originalName)

  await editor.getByRole('button', {
    name: 'Create workspace',
    exact: true,
  }).click()

  const businessCard = page.locator('article').filter({
    has: page.getByRole('heading', {
      name: originalName,
      exact: true,
    }),
  })

  await expect(businessCard).toBeVisible()

  await expect(
    businessCard.getByText('Administrator', { exact: true })
  ).toBeVisible()

  await expect(
    personalCard.getByText('Active', { exact: true })
  ).toBeVisible()

  const createdList = await request.get(`${api}/workspaces`, {
    headers,
  })

  expect(createdList.status()).toBe(200)

  const createdItems = (await createdList.json()).data.items

  expect(createdItems).toHaveLength(2)

  const business = createdItems.find(
    (item: { name: string }) => item.name === originalName
  )

  expect(business).toBeTruthy()
  expect(business.role).toBe('ADMIN')
  expect(business.id).not.toBe(personal.id)

  await fixtures.trackWorkspace(
    account,
    business.id,
    originalName
  )

  console.log('PASS: Workspace created and persisted')

  await businessCard.getByRole('button', {
    name: 'Rename',
    exact: true,
  }).click()

  const renameEditor = page.getByRole('region', {
    name: 'Rename workspace',
  })

  await expect(
    renameEditor.getByLabel('Workspace name')
  ).toHaveValue(originalName)

  await renameEditor.getByLabel('Workspace name').fill(updatedName)

  await renameEditor.getByRole('button', {
    name: 'Save changes',
    exact: true,
  }).click()

  const updatedCard = page.locator('article').filter({
    has: page.getByRole('heading', {
      name: updatedName,
      exact: true,
    }),
  })

  await expect(updatedCard).toBeVisible()
  await expect(businessCard).toHaveCount(0)

  const details = await request.get(
    `${api}/workspaces/${business.id}`,
    { headers }
  )

  expect(details.status()).toBe(200)
  expect((await details.json()).data.name).toBe(updatedName)

  console.log('PASS: Workspace rename persisted')

  await updatedCard.getByRole('button', {
    name: 'Switch workspace',
    exact: true,
  }).click()

  const switcher = page.getByRole('combobox', {
    name: 'Switch workspace',
    exact: true,
  })

  await expect(switcher).toHaveValue(business.id)

  await expect(
    updatedCard.getByText('Active', { exact: true })
  ).toBeVisible()

  console.log('PASS: Workspace card switching')

  await page.reload()

  await expect(switcher).toHaveValue(business.id)

  await expect(
    updatedCard.getByText('Active', { exact: true })
  ).toBeVisible()

  console.log('PASS: Active workspace survives reload')

  await personalCard.getByRole('button', {
    name: 'Switch workspace',
    exact: true,
  }).click()

  await expect(switcher).toHaveValue(personal.id)

  console.log('PASS: Switching back to personal workspace')

  await page.setViewportSize({
    width: 390,
    height: 844,
  })

  await expect(updatedCard).toBeVisible()

  const hasOverflow = await page.evaluate(() => {
    return document.documentElement.scrollWidth >
      document.documentElement.clientWidth + 1
  })

  expect(hasOverflow).toBe(false)

  console.log('PASS: Mobile layout without horizontal overflow')

  expect(browserErrors).toEqual([])

  console.log('PASS: No unexpected browser errors')
  console.log('ALL WORKSPACE MANAGEMENT CHECKS PASSED')
  } finally {
    await fixtures.cleanup()
  }
})
