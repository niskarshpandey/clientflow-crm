import { chromium } from '@playwright/test'
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { resolve } from 'node:path'

export default async function globalSetup() {
  const serverPath = resolve(process.cwd(), '../server')

  execFileSync(
    process.execPath,
    ['scripts/test-preflight.cjs'],
    {
      cwd: serverPath,
      stdio: 'inherit'
    }
  )

  const browser = await chromium.launch({
    headless: true
  })

  try {
    const page = await browser.newPage()

    const response = await page.goto(
      'http://localhost:5174',
      { timeout: 15000 }
    )

    assert.equal(response?.status(), 200)

    const result = await page.evaluate(async () => {
      const modulePath = '/src/api/client.ts'
      const module = await import(modulePath)

      return module.apiRequest('/health')
    })

    assert.equal(result.success, true)
    assert.equal(result.environment, 'test')

    console.log('PASS: Test frontend available')
    console.log('PASS: Test frontend API routing')
    console.log('FRONTEND PREFLIGHT PASSED')
  } finally {
    await browser.close()
  }
}
