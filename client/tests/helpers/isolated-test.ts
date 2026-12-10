import { test as base } from '@playwright/test'
import { createRequire } from 'node:module'
import { resolve } from 'node:path'

export { expect } from '@playwright/test'

type Account = {
  id: string
  email: string
  password: string
  token: string
}

type FixtureSession = {
  createUser: (
    label: string,
    name?: string
  ) => Promise<Account>
  createWorkspace: (owner: Account, name: string) => Promise<{ id: string }>
  addMember: (workspaceId: string, userId: string, role: 'SUB_ADMIN' | 'USER') => Promise<string>
  verifyEmail: (account: Account) => Promise<unknown>
  issueVerificationToken: (account: Account) => Promise<string>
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

export const test = base.extend<{
  fixtures: FixtureSession
}>({
  // Playwright requires object destructuring for fixture dependencies.
  // eslint-disable-next-line no-empty-pattern
  fixtures: async ({}, runTest) => {
    const session = await createFixtureSession()

    try {
      await runTest(session)
    } finally {
      await session.cleanup()
    }
  },
})
