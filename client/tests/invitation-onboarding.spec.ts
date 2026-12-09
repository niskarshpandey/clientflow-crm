import { test, expect } from '@playwright/test'

test.use({ baseURL: 'http://localhost:5174' })

const token = 'a'.repeat(64)
const storageKey = 'clientflow_pending_invitation_v1'

test('Invitation token is removed from browser URL', async ({ page }) => {
  await page.goto(`/accept-invitation#token=${token}`)

  await expect(page).toHaveURL(/\/accept-invitation$/)

  const saved = await page.evaluate((key) => {
    return JSON.parse(sessionStorage.getItem(key) || 'null')
  }, storageKey)

  expect(saved?.token).toBe(token)
  expect(saved?.expiresAt).toBeGreaterThan(Date.now())

  expect(page.url()).not.toContain(token)
})

test('Invitation survives same-tab reload', async ({ page }) => {
  await page.goto(`/accept-invitation#token=${token}`)
  await page.reload()

  await expect(page).toHaveURL(/\/accept-invitation$/)

  const saved = await page.evaluate((key) => {
    return JSON.parse(sessionStorage.getItem(key) || 'null')
  }, storageKey)

  expect(saved?.token).toBe(token)
})

test('Malformed invitation token is rejected', async ({ page }) => {
  await page.goto('/accept-invitation#token=invalid-token')

  await expect(page).toHaveURL(/\/accept-invitation$/)

  const saved = await page.evaluate((key) => {
    return sessionStorage.getItem(key)
  }, storageKey)

  expect(saved).toBeNull()
})

test('Duplicate invitation tokens are rejected', async ({ page }) => {
  await page.goto(
    `/accept-invitation#token=${token}&token=${token}`
  )

  await expect(page).toHaveURL(/\/accept-invitation$/)

  const saved = await page.evaluate((key) => {
    return sessionStorage.getItem(key)
  }, storageKey)

  expect(saved).toBeNull()
})

test('Opening invitation does not automatically accept it', async ({ page }) => {
  let acceptanceRequests = 0

  page.on('request', (request) => {
    if (
      request.method() === 'POST' &&
      request.url().includes('/workspaces/invitations/accept')
    ) {
      acceptanceRequests++
    }
  })

  await page.goto(`/accept-invitation#token=${token}`)

  await expect(
    page.getByRole('link', { name: /sign in|log in/i })
  ).toBeVisible()

  expect(acceptanceRequests).toBe(0)
})

test('Expired locally stored invitation is removed', async ({ page }) => {
  await page.goto(`/accept-invitation#token=${token}`)

  await page.evaluate(({ key, token }) => {
    sessionStorage.setItem(
      key,
      JSON.stringify({
        token,
        expiresAt: Date.now() - 1000
      })
    )
  }, { key: storageKey, token })

  await page.reload()

  await expect.poll(async () => {
    return page.evaluate((key) => {
      return sessionStorage.getItem(key)
    }, storageKey)
  }).toBeNull()
})
