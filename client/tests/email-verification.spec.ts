import { test, expect } from '@playwright/test'

const baseUrl = 'http://localhost:5174'
const fakeToken = 'a'.repeat(64)

test.describe('Email verification link security', () => {
  test('removes token from browser address bar', async ({ page }) => {
    await page.goto(
      `${baseUrl}/verify-email#token=${fakeToken}`
    )

    await expect(
      page.getByRole('heading', {
        name: 'Verify your email',
        exact: true,
      })
    ).toBeVisible()

    await expect(page).toHaveURL(
      `${baseUrl}/verify-email`
    )

    const persisted = await page.evaluate(value => {
      return [
        ...Object.values(localStorage),
        ...Object.values(sessionStorage),
        document.cookie,
        JSON.stringify(history.state),
      ].some(entry => entry.includes(value))
    }, fakeToken)

    expect(persisted).toBe(false)
  })

  test('opening link does not automatically confirm email', async ({ page }) => {
    let confirmationRequests = 0

    page.on('request', request => {
      if (
        request.url().includes('/auth/verification/confirm')
      ) {
        confirmationRequests++
      }
    })

    await page.goto(
      `${baseUrl}/verify-email#token=${fakeToken}`
    )

    await expect(
      page.getByRole('link', {
        name: 'Sign in to continue',
      })
    ).toBeVisible()

    expect(confirmationRequests).toBe(0)
  })

  test('guest is redirected to login without leaking token', async ({ page }) => {
    await page.goto(
      `${baseUrl}/verify-email#token=${fakeToken}`
    )

    await page.getByRole('link', {
      name: 'Sign in to continue',
    }).click()

    await expect(page).toHaveURL(`${baseUrl}/login`)

    const state = await page.evaluate(
      () => JSON.stringify(history.state)
    )

    expect(state).not.toContain(fakeToken)
    expect(state).toContain('/verify-email')
  })

  test('malformed token is removed from URL', async ({ page }) => {
    await page.goto(
      `${baseUrl}/verify-email#token=invalid-token`
    )

    await expect(page).toHaveURL(
      `${baseUrl}/verify-email`
    )

    await expect(
      page.getByRole('link', {
        name: 'Sign in to continue',
      })
    ).toBeVisible()
  })

  test('duplicate token parameters are removed', async ({ page }) => {
    await page.goto(
      `${baseUrl}/verify-email#token=${fakeToken}&token=${fakeToken}`
    )

    await expect(page).toHaveURL(
      `${baseUrl}/verify-email`
    )

    await expect(
      page.getByRole('heading', {
        name: 'Verify your email',
        exact: true,
      })
    ).toBeVisible()
  })
})
