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

const frontend = 'http://localhost:5174'
const api = 'http://localhost:5001/api'

test('Workspace role-based browser authorization', async ({
  browser,
  request,
}) => {
  const fixtures = await createFixtureSession()

  try {
    const admin = await fixtures.createUser('admin')
    const subadmin = await fixtures.createUser('subadmin')
    const user = await fixtures.createUser('user')
    const outsider = await fixtures.createUser('outsider')

    const workspace = await fixtures.createWorkspace(
      admin,
      `Role Test ${fixtures.runId.slice(0, 8)}`
    )

    await fixtures.addMember(
      workspace.id,
      subadmin.id,
      'SUB_ADMIN'
    )

    await fixtures.addMember(
      workspace.id,
      user.id,
      'USER'
    )

    const scenarios = [
      {
        account: admin,
        role: 'ADMIN',
        label: 'Administrator',
        canRename: true,
      },
      {
        account: subadmin,
        role: 'SUB_ADMIN',
        label: 'Sub Administrator',
        canRename: false,
      },
      {
        account: user,
        role: 'USER',
        label: 'Member',
        canRename: false,
      },
    ]

    for (const scenario of scenarios) {
      const context = await browser.newContext({
        viewport: {
          width: 1440,
          height: 900,
        },
      })

      try {
        const page = await context.newPage()

        const runtimeErrors: string[] = []

        page.on('pageerror', error => {
          runtimeErrors.push(error.message)
        })

        await page.addInitScript(({ token }) => {
          sessionStorage.setItem(
            'clientflow_token',
            token
          )
        }, { token: scenario.account.token })

        await page.goto(`${frontend}/workspaces`)

        await expect(
          page.getByRole('heading', {
            name: 'Workspaces',
            exact: true,
          })
        ).toBeVisible()

        const card = page.locator('article').filter({
          has: page.getByRole('heading', {
            name: workspace.name,
            exact: true,
          }),
        })

        await expect(card).toBeVisible()

        await expect(
          card.getByText(scenario.label, {
            exact: true,
          })
        ).toBeVisible()

        console.log(
          `PASS: ${scenario.role} workspace visible`
        )

        const rename = card.getByRole('button', {
          name: 'Rename',
          exact: true,
        })

        if (scenario.canRename) {
          await expect(rename).toBeVisible()
          await expect(rename).toBeEnabled()
        } else {
          await expect(rename).toHaveCount(0)
        }

        console.log(
          `PASS: ${scenario.role} rename control`
        )

        await expect(
          page.getByRole('button', {
            name: 'Create workspace',
            exact: true,
          })
        ).toBeEnabled()

        console.log(
          `PASS: ${scenario.role} can create own workspace`
        )

        await card.getByRole('button', {
          name: 'Switch workspace',
          exact: true,
        }).click()

        await expect(
          page.getByRole('combobox', {
            name: 'Switch workspace',
            exact: true,
          })
        ).toHaveValue(workspace.id)

        await expect(
          card.getByText('Active', {
            exact: true,
          })
        ).toBeVisible()

        console.log(
          `PASS: ${scenario.role} workspace switching`
        )

        await page.reload()

        await expect(
          page.getByRole('combobox', {
            name: 'Switch workspace',
            exact: true,
          })
        ).toHaveValue(workspace.id)

        console.log(
          `PASS: ${scenario.role} selection persistence`
        )

        if (!scenario.canRename) {
          const denied = await request.patch(
            `${api}/workspaces/${workspace.id}`,
            {
              headers: {
                Authorization:
                  `Bearer ${scenario.account.token}`,
              },
              data: {
                name: 'Unauthorized Rename',
              },
            }
          )

          expect(denied.status()).toBe(403)

          await page.reload()

          await expect(card).toBeVisible()

          console.log(
            `PASS: ${scenario.role} direct API rename blocked`
          )
        }

        expect(runtimeErrors).toEqual([])

      } finally {
        await context.close()
      }
    }

    const outsiderContext = await browser.newContext()

    try {
      const page = await outsiderContext.newPage()

      await page.addInitScript(({ token }) => {
        sessionStorage.setItem(
          'clientflow_token',
          token
        )
      }, { token: outsider.token })

      await page.goto(`${frontend}/workspaces`)

      await expect(
        page.getByRole('heading', {
          name: 'Workspaces',
          exact: true,
        })
      ).toBeVisible()

      await expect(
        page.locator('article').filter({
          has: page.getByRole('heading', {
            name: workspace.name,
            exact: true,
          }),
        })
      ).toHaveCount(0)

      const denied = await request.get(
        `${api}/workspaces/${workspace.id}`,
        {
          headers: {
            Authorization: `Bearer ${outsider.token}`,
          },
        }
      )

      expect(denied.status()).toBe(404)

      console.log('PASS: Outsider browser and API isolation')

    } finally {
      await outsiderContext.close()
    }

    const persisted = await request.get(
      `${api}/workspaces/${workspace.id}`,
      {
        headers: {
          Authorization: `Bearer ${admin.token}`,
        },
      }
    )

    expect(persisted.status()).toBe(200)

    expect(
      (await persisted.json()).data.name
    ).toBe(workspace.name)

    console.log('PASS: Workspace name remains unchanged')

  } finally {
    await fixtures.cleanup()
  }

  console.log('ALL ROLE-BASED BROWSER CHECKS PASSED')
})
