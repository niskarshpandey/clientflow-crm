import type { Page } from '@playwright/test'
import { test, expect } from './helpers/isolated-test'

const baseUrl = 'http://localhost:5174'
const channelName = 'clientflow-auth-sync-v1'

async function authenticate(
  page: Page,
  token: string
) {
  await page.addInitScript(value => {
    sessionStorage.setItem('clientflow_token', value)
  }, token)
}

function banner(page: Page) {
  return page.getByRole('region', {
    name: 'Email verification',
    exact: true
  })
}

async function confirm(page: Page) {
  await page.getByRole('button', {
    name: 'Confirm email address',
    exact: true
  }).click()

  await expect(page.getByRole('heading', {
    name: 'Email verified',
    exact: true
  })).toBeVisible()
}

async function broadcast(page: Page, userId: string) {
  await page.evaluate(({ channelName, userId }) => {
    const channel = new BroadcastChannel(channelName)

    channel.postMessage({
      type: 'EMAIL_VERIFIED',
      userId
    })

    channel.close()
  }, { channelName, userId })
}

test.describe('Email verification synchronization', () => {
  test('same account synchronizes across tabs without reload',
    async ({ page, context, fixtures }) => {
      const account = await fixtures.createUser('sync-same')
      const token = await fixtures.issueVerificationToken(account)

      await authenticate(page, account.token)
      await page.goto(baseUrl + '/dashboard')

      await expect(banner(page)).toBeVisible()

      const second = await context.newPage()

      await authenticate(second, account.token)

      await second.goto(
        baseUrl + '/verify-email#token=' + token
      )

      let navigations = 0

      page.on('framenavigated', frame => {
        if (frame === page.mainFrame()) navigations++
      })

      await confirm(second)

      await expect(banner(page)).toHaveCount(0)

      expect(navigations).toBe(0)

      await page.reload()

      await expect(page.getByRole('heading', {
        name: 'Verify your email address'
      })).toHaveCount(0)
    }
  )

  test('verification does not affect a different account',
    async ({ page, context, fixtures }) => {
      const first = await fixtures.createUser('sync-first')
      const second = await fixtures.createUser('sync-second')

      const token = await fixtures.issueVerificationToken(second)

      await authenticate(page, first.token)
      await page.goto(baseUrl + '/dashboard')

      await expect(banner(page)).toBeVisible()

      const otherTab = await context.newPage()

      await authenticate(otherTab, second.token)

      await otherTab.goto(
        baseUrl + '/verify-email#token=' + token
      )

      await confirm(otherTab)

      await expect(banner(page)).toBeVisible()
      await expect(banner(page)).toContainText(first.email)

      const liveStatus = await page.evaluate(async () => {
        const token = sessionStorage.getItem('clientflow_token')

        const response = await fetch(
          'http://localhost:5001/api/auth/me',
          {
            headers: {
              Authorization: 'Bearer ' + token
            },
            cache: 'no-store'
          }
        )

        if (!response.ok) {
          throw new Error('Account status request failed')
        }

        const body = await response.json()

        return body.data.emailVerifiedAt
      })

      expect(liveStatus).toBeNull()

      await expect(banner(page)).toBeVisible()

      await page.reload()

      await expect(banner(page)).toBeVisible()
      await expect(banner(page)).toContainText(first.email)
    }
  )

  test('fake broadcast cannot verify an account',
    async ({ page, context, fixtures }) => {
      const account = await fixtures.createUser('sync-fake')

      await authenticate(page, account.token)
      await page.goto(baseUrl + '/dashboard')

      await expect(banner(page)).toBeVisible()

      const sender = await context.newPage()

      await sender.goto(baseUrl + '/login')

      await page.evaluate(() => {
        document.addEventListener(
          'visibilitychange',
          event => event.stopImmediatePropagation(),
          true
        )
      })

      const refreshed = page.waitForResponse(response =>
        response.url().endsWith('/api/auth/me') &&
        response.status() === 200
      )

      await broadcast(sender, account.id)

      const response = await refreshed
      const body = await response.json()

      expect(body.data.emailVerifiedAt).toBeNull()

      await expect(banner(page)).toBeVisible()
    }
  )

  test('visibility refresh works without BroadcastChannel',
    async ({ page, context, fixtures }) => {
      const account = await fixtures.createUser('sync-fallback')
      const token = await fixtures.issueVerificationToken(account)

      await page.addInitScript(() => {
        Object.defineProperty(window, 'BroadcastChannel', {
          value: undefined,
          configurable: true
        })
      })

      await authenticate(page, account.token)
      await page.goto(baseUrl + '/dashboard')

      await expect(banner(page)).toBeVisible()

      const second = await context.newPage()

      await authenticate(second, account.token)

      await second.goto(
        baseUrl + '/verify-email#token=' + token
      )

      await confirm(second)

      await page.bringToFront()

      await page.evaluate(() => {
        document.dispatchEvent(new Event('visibilitychange'))
      })

      await expect(banner(page)).toHaveCount(0)
    }
  )
})
