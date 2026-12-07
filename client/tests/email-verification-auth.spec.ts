import { test, expect } from '@playwright/test'
import type { Page } from '@playwright/test'
import { createRequire } from 'node:module'
import { randomBytes } from 'node:crypto'

const require = createRequire(import.meta.url)

const baseUrl = 'http://localhost:5174'
const apiUrl = 'http://localhost:5001/api'

type Account = {
  id: string
  email: string
  password: string
  token: string
}

type FixtureSession = {
  createUser: (label: string) => Promise<Account>
  issueVerificationToken: (account: Account) => Promise<string>
  expireVerificationToken: (account: Account) => Promise<void>
  cleanup: () => Promise<void>
}

const { createFixtureSession } = require(
  '../../server/tests/helpers/workspace-fixtures.cjs'
) as {
  createFixtureSession: () => Promise<FixtureSession>
}

async function authenticate(page: Page, account: Account) {
  await page.addInitScript(token => {
    if (location.origin === 'http://localhost:5174') {
      sessionStorage.setItem('clientflow_token', token)
    }
  }, account.token)
}

async function assertUnverified(page: Page, account: Account) {
  const response = await page.request.get(`${apiUrl}/auth/me`, {
    headers: {
      Authorization: `Bearer ${account.token}`,
    },
  })

  expect(response.status()).toBe(200)

  const body = await response.json()

  expect(body.data.id).toBe(account.id)
  expect(body.data.emailVerifiedAt).toBeNull()
}

function generateInvalidToken() {
  return randomBytes(32).toString('hex')
}


test('authenticated invalid token is rejected', async ({ page }) => {
  const fixtures = await createFixtureSession()

  try {
    const account = await fixtures.createUser('verify-invalid')

    await authenticate(page, account)

    const invalidToken = generateInvalidToken()

    await page.goto(
      `${baseUrl}/verify-email#token=${invalidToken}`
    )

    await expect(page).toHaveURL(`${baseUrl}/verify-email`)

    await expect(
      page.getByText(account.email, { exact: true })
    ).toBeVisible()

    const responsePromise = page.waitForResponse(response =>
      response.url().endsWith('/auth/verification/confirm') &&
      response.request().method() === 'POST'
    )

    await page.getByRole('button', {
      name: 'Confirm email address',
    }).click()

    const response = await responsePromise

    expect(response.status()).toBe(400)

    const body = await response.json()

    expect(body.code).toBe('INVALID_TOKEN')

    await expect(page.getByRole('alert')).toContainText(
      'This link is invalid'
    )

    await assertUnverified(page, account)
  } finally {
    await fixtures.cleanup()
  }
})

test('authenticated malformed token cannot be submitted', async ({ page }) => {
  const fixtures = await createFixtureSession()

  try {
    const account = await fixtures.createUser('verify-malformed')

    await authenticate(page, account)

    await page.goto(
      `${baseUrl}/verify-email#token=invalid-token`
    )

    await expect(page).toHaveURL(`${baseUrl}/verify-email`)

    await expect(
      page.getByText('No valid verification link is available.', {
        exact: false,
      })
    ).toBeVisible()

    await expect(
      page.getByRole('button', {
        name: 'Confirm email address',
      })
    ).toHaveCount(0)

    await assertUnverified(page, account)
  } finally {
    await fixtures.cleanup()
  }
})

test('authenticated duplicate tokens cannot be submitted', async ({ page }) => {
  const fixtures = await createFixtureSession()

  try {
    const account = await fixtures.createUser('verify-duplicate')

    await authenticate(page, account)

    const token = generateInvalidToken()

    await page.goto(
      `${baseUrl}/verify-email#token=${token}&token=${token}`
    )

    await expect(page).toHaveURL(`${baseUrl}/verify-email`)

    await expect(
      page.getByText('No valid verification link is available.', {
        exact: false,
      })
    ).toBeVisible()

    await expect(
      page.getByRole('button', {
        name: 'Confirm email address',
      })
    ).toHaveCount(0)

    await assertUnverified(page, account)
  } finally {
    await fixtures.cleanup()
  }
})

test('login preserves pending verification link without automatic confirmation', async ({ page }) => {
  const fixtures = await createFixtureSession()

  try {
    const account = await fixtures.createUser('verify-login')
    const invalidToken = generateInvalidToken()

    let confirmationRequests = 0

    page.on('request', request => {
      if (
        request.url().endsWith('/auth/verification/confirm') &&
        request.method() === 'POST'
      ) {
        confirmationRequests++
      }
    })

    await page.goto(
      `${baseUrl}/verify-email#token=${invalidToken}`
    )

    await page.getByRole('link', {
      name: 'Sign in to continue',
    }).click()

    await expect(page).toHaveURL(`${baseUrl}/login`)

    await page.locator('input[type="email"]').fill(account.email)
    await page.locator('input[type="password"]').fill(account.password)

    await page.locator('button[type="submit"]').click()

    await expect(page).toHaveURL(`${baseUrl}/verify-email`)

    await expect(
      page.getByRole('button', {
        name: 'Confirm email address',
      })
    ).toBeVisible()

    await expect(
      page.getByText(account.email, { exact: true })
    ).toBeVisible()

    expect(confirmationRequests).toBe(0)

    const persisted = await page.evaluate(value => {
      return [
        ...Object.values(localStorage),
        ...Object.values(sessionStorage),
        document.cookie,
        JSON.stringify(history.state),
      ].some(entry => entry.includes(value))
    }, invalidToken)

    expect(persisted).toBe(false)

    await assertUnverified(page, account)
  } finally {
    await fixtures.cleanup()
  }
})


test('unverified account can access dashboard', async ({ page }) => {
  const fixtures = await createFixtureSession()

  try {
    const account = await fixtures.createUser('verify-dashboard')

    await authenticate(page, account)

    await page.goto(`${baseUrl}/dashboard`)

    await expect(page).toHaveURL(`${baseUrl}/dashboard`)

    const banner = page.getByRole('region', {
      name: 'Email verification',
    })

    await expect(banner).toBeVisible()

    await expect(banner).toContainText(account.email)

    await expect(
      banner.getByRole('button', {
        name: 'Send verification email',
      })
    ).toBeEnabled()

    await assertUnverified(page, account)
  } finally {
    await fixtures.cleanup()
  }
})

test('unavailable email delivery is handled safely', async ({ page }) => {
  const fixtures = await createFixtureSession()

  try {
    const account = await fixtures.createUser('verify-delivery')

    await authenticate(page, account)

    await page.goto(`${baseUrl}/dashboard`)

    const banner = page.getByRole('region', {
      name: 'Email verification',
    })

    await expect(banner).toBeVisible()

    const responsePromise = page.waitForResponse(response =>
      response.url().endsWith('/auth/verification/request') &&
      response.request().method() === 'POST'
    )

    await banner.getByRole('button', {
      name: 'Send verification email',
    }).click()

    const response = await responsePromise

    expect(response.status()).toBe(503)

    const body = await response.json()

    expect(body.code).toBe('DELIVERY_UNAVAILABLE')

    await expect(
      banner.getByRole('alert')
    ).toContainText('Email delivery is currently unavailable')

    await expect(
      banner.getByRole('button', {
        name: 'Send verification email',
      })
    ).toBeEnabled()

    await expect(page).toHaveURL(`${baseUrl}/dashboard`)

    await assertUnverified(page, account)
  } finally {
    await fixtures.cleanup()
  }
})


test('successful verification updates account and prevents replay', async ({ page }) => {
  const fixtures = await createFixtureSession()

  try {
    const account = await fixtures.createUser('verify-success')
    const token = await fixtures.issueVerificationToken(account)

    await authenticate(page, account)

    await page.goto(`${baseUrl}/dashboard`)

    await expect(
      page.getByRole('region', {
        name: 'Email verification',
      })
    ).toBeVisible()

    await assertUnverified(page, account)

    await page.goto(
      `${baseUrl}/verify-email#token=${token}`
    )

    await expect(page).toHaveURL(`${baseUrl}/verify-email`)

    await expect(
      page.getByText(account.email, { exact: true })
    ).toBeVisible()

    await assertUnverified(page, account)

    const responsePromise = page.waitForResponse(response =>
      response.url().endsWith('/auth/verification/confirm') &&
      response.request().method() === 'POST'
    )

    await page.getByRole('button', {
      name: 'Confirm email address',
    }).click()

    const response = await responsePromise

    expect(response.status()).toBe(200)

    const body = await response.json()

    expect(body.code).toBe('EMAIL_VERIFIED')
    expect(body.data.emailVerifiedAt).toBeTruthy()

    await expect(
      page.getByRole('heading', {
        name: 'Email verified',
        exact: true,
      })
    ).toBeVisible()

    await page.getByRole('link', {
      name: 'Continue to dashboard',
    }).click()

    await expect(page).toHaveURL(`${baseUrl}/dashboard`)

    await expect(
      page.getByRole('region', {
        name: 'Email verification',
      })
    ).toHaveCount(0)

    const me = await page.request.get(`${apiUrl}/auth/me`, {
      headers: {
        Authorization: `Bearer ${account.token}`,
      },
    })

    expect(me.status()).toBe(200)

    const profile = await me.json()

    expect(profile.data.id).toBe(account.id)
    expect(profile.data.emailVerifiedAt).toBe(
      body.data.emailVerifiedAt
    )

    const replay = await page.request.post(
      `${apiUrl}/auth/verification/confirm`,
      {
        headers: {
          Authorization: `Bearer ${account.token}`,
        },
        data: { token },
      }
    )

    expect(replay.status()).toBe(400)
    expect((await replay.json()).code).toBe('INVALID_TOKEN')

    const afterReplay = await page.request.get(
      `${apiUrl}/auth/me`,
      {
        headers: {
          Authorization: `Bearer ${account.token}`,
        },
      }
    )

    expect(afterReplay.status()).toBe(200)

    expect((await afterReplay.json()).data.emailVerifiedAt)
      .toBe(profile.data.emailVerifiedAt)

    console.log('PASS: Successful browser verification')
    console.log('PASS: Dashboard banner removed')
    console.log('PASS: Verification status persisted')
    console.log('PASS: Token replay rejected')
  } finally {
    await fixtures.cleanup()
  }
})


test('cross-account verification token is rejected', async ({ page }) => {
  const fixtures = await createFixtureSession()

  try {
    const owner = await fixtures.createUser('verify-owner')
    const outsider = await fixtures.createUser('verify-outsider')

    const token = await fixtures.issueVerificationToken(owner)

    await authenticate(page, outsider)

    await page.goto(
      `${baseUrl}/verify-email#token=${token}`
    )

    await expect(
      page.getByText(outsider.email, { exact: true })
    ).toBeVisible()

    const responsePromise = page.waitForResponse(response =>
      response.url().endsWith('/auth/verification/confirm') &&
      response.request().method() === 'POST'
    )

    await page.getByRole('button', {
      name: 'Confirm email address',
    }).click()

    const response = await responsePromise

    expect(response.status()).toBe(400)
    expect((await response.json()).code).toBe('INVALID_TOKEN')

    await expect(page.getByRole('alert')).toContainText(
      'This link is invalid'
    )

    await assertUnverified(page, owner)
    await assertUnverified(page, outsider)

    const validOwnerConfirmation = await page.request.post(
      `${apiUrl}/auth/verification/confirm`,
      {
        headers: {
          Authorization: `Bearer ${owner.token}`,
        },
        data: { token },
      }
    )

    expect(validOwnerConfirmation.status()).toBe(200)

    expect((await validOwnerConfirmation.json()).code)
      .toBe('EMAIL_VERIFIED')

    await assertUnverified(page, outsider)

    console.log('PASS: Cross-account verification rejected')
    console.log('PASS: Original owner token remains usable')
    console.log('PASS: Outsider remains unverified')
  } finally {
    await fixtures.cleanup()
  }
})

test('expired verification token is rejected and removed from UI', async ({ page }) => {
  const fixtures = await createFixtureSession()

  try {
    const account = await fixtures.createUser('verify-expired')
    const token = await fixtures.issueVerificationToken(account)

    await fixtures.expireVerificationToken(account)

    await authenticate(page, account)

    await page.goto(
      `${baseUrl}/verify-email#token=${token}`
    )

    await expect(
      page.getByText(account.email, { exact: true })
    ).toBeVisible()

    const responsePromise = page.waitForResponse(response =>
      response.url().endsWith('/auth/verification/confirm') &&
      response.request().method() === 'POST'
    )

    await page.getByRole('button', {
      name: 'Confirm email address',
    }).click()

    const response = await responsePromise

    expect(response.status()).toBe(410)
    expect((await response.json()).code).toBe('EXPIRED_TOKEN')

    await expect(page.getByRole('alert')).toContainText(
      'This link has expired'
    )

    await expect(
      page.getByRole('button', {
        name: 'Confirm email address',
      })
    ).toHaveCount(0)

    await assertUnverified(page, account)

    console.log('PASS: Expired token rejected')
    console.log('PASS: Expired token removed from confirmation UI')
    console.log('PASS: Account remains unverified')
  } finally {
    await fixtures.cleanup()
  }
})
