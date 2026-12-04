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

test('Workspace mutation locks and restores sidebar controls', async ({
  page,
}) => {
  const fixtures = await createFixtureSession()

  try {
    const account = await fixtures.createUser('concurrency')
    const name = `Concurrency ${fixtures.runId}`

    fixtures.expectWorkspace(account, name)

    await page.addInitScript(token => {
      sessionStorage.setItem('clientflow_token', token)
    }, account.token)

    await page.goto('http://localhost:5174/workspaces')

    await expect(
      page.getByRole('heading', {
        name: 'Workspaces',
        exact: true,
      })
    ).toBeVisible()

    const switcher = page.getByRole('combobox', {
      name: 'Switch workspace',
      exact: true,
    })

    const refresh = page.getByRole('button', {
      name: 'Refresh workspaces',
      exact: true,
    })

    const create = page.getByRole('button', {
      name: 'Create workspace',
      exact: true,
    })

    await expect(switcher).toBeEnabled()
    await expect(refresh).toBeEnabled()

    await create.click()

    const editor = page.getByRole('region', {
      name: 'Create a new workspace',
    })

    await editor.getByLabel('Workspace name').fill(name)

    let releaseRequest: () => void = () => {}

    const gate = new Promise<void>(resolveGate => {
      releaseRequest = resolveGate
    })

    const endpoint = '**/api/workspaces'

    let intercepted = false

    await page.route(endpoint, async route => {
      if (route.request().method() !== 'POST') {
        await route.continue()
        return
      }

      intercepted = true

      await gate

      await route.fulfill({
        status: 503,
        contentType: 'application/json',
        body: JSON.stringify({
          success: false,
          message: 'Simulated workspace failure',
        }),
      })
    })

    try {
      await editor.getByRole('button', {
        name: 'Create workspace',
        exact: true,
      }).click()

      await expect.poll(() => intercepted).toBe(true)

      await expect(switcher).toBeDisabled()
      await expect(refresh).toBeDisabled()

      await expect(
        page.getByRole('region', {
          name: 'Workspace selection',
          exact: true,
        }).getByRole('status').filter({
          hasText: 'Saving workspace...',
        })
      ).toBeVisible()

      console.log('PASS: Sidebar locked during pending mutation')
    } finally {
      releaseRequest()
    }

    await expect(editor.getByRole('alert')).toBeVisible()

    await expect(switcher).toBeEnabled()
    await expect(refresh).toBeEnabled()

    await expect(
      editor.getByLabel('Workspace name')
    ).toHaveValue(name)

    console.log('PASS: Failed mutation unlocks sidebar')
    console.log('PASS: Failed mutation preserves form input')

    await page.unroute(endpoint)

    await editor.getByRole('button', {
      name: 'Create workspace',
      exact: true,
    }).click()

    await expect(
      page.getByRole('heading', {
        name,
        exact: true,
      })
    ).toBeVisible()

    await expect(switcher).toBeEnabled()
    await expect(refresh).toBeEnabled()

    console.log('PASS: Successful retry restores workspace controls')
    console.log('ALL WORKSPACE CONCURRENCY CHECKS PASSED')
  } finally {
    await fixtures.cleanup()
  }
})

test('Workspace rename locks sidebar controls', async ({ page }) => {
  const fixtures = await createFixtureSession()

  let releaseRequest: () => void = () => {}

  const gate = new Promise<void>(resolve => {
    releaseRequest = resolve
  })

  try {
    const account = await fixtures.createUser('rename-lock')
    const updatedName = `Rename Lock ${fixtures.runId}`

    await page.addInitScript(token => {
      sessionStorage.setItem('clientflow_token', token)
    }, account.token)

    await page.goto('http://localhost:5174/workspaces')

    await expect(page.getByRole('heading', {
      name: 'Workspaces',
      exact: true,
    })).toBeVisible()

    const personalCard = page.locator('article').filter({
      has: page.getByText('Active', { exact: true }),
    })

    const selector = page.getByRole('combobox', {
      name: 'Switch workspace',
      exact: true,
    })

    const refresh = page.getByRole('button', {
      name: 'Refresh workspaces',
      exact: true,
    })

    const create = page.getByRole('button', {
      name: 'Create workspace',
      exact: true,
    })

    const workspaceId = await selector.inputValue()

    expect(workspaceId).not.toBe('')

    let renameStarted = false

    await page.route(
      `**/api/workspaces/${workspaceId}`,
      async route => {
        if (route.request().method() !== 'PATCH') {
          await route.continue()
          return
        }

        renameStarted = true

        await gate
        await route.continue()
      }
    )

    await personalCard.getByRole('button', {
      name: 'Rename',
      exact: true,
    }).click()

    const editor = page.getByRole('region', {
      name: 'Rename workspace',
    })

    await editor.getByLabel('Workspace name').fill(updatedName)

    await editor.getByRole('button', {
      name: 'Save changes',
      exact: true,
    }).click()

    await expect.poll(() => renameStarted).toBe(true)

    await expect(selector).toBeDisabled()
    await expect(refresh).toBeDisabled()
    await expect(create).toBeDisabled()

    console.log('PASS: Sidebar locked during pending rename')

    releaseRequest()

    const renamedCard = page.locator('article').filter({
      has: page.getByRole('heading', {
        name: updatedName,
        exact: true,
      }),
    })

    await expect(renamedCard).toBeVisible()

    await expect(selector).toBeEnabled()
    await expect(refresh).toBeEnabled()
    await expect(create).toBeEnabled()

    await page.reload()

    await expect(renamedCard).toBeVisible()
    await expect(selector).toHaveValue(workspaceId)

    console.log('PASS: Rename unlocks workspace controls')
    console.log('PASS: Renamed workspace persists after reload')
    console.log('PASS: Active workspace identity preserved')
  } finally {
    releaseRequest()
    await page.close()
    await fixtures.cleanup()
  }
})
