const test = require('node:test')
const assert = require('node:assert/strict')
const { spawnSync } = require('node:child_process')
const { randomBytes } = require('node:crypto')

test('Production startup rejects unsafe origins, database options, secrets and incomplete mail', () => {
  const secret = randomBytes(48).toString('hex')
  const settings = {
    NODE_ENV: 'production', JWT_SECRET: secret, CLIENT_URL: 'https://crm.example.invalid',
    DATABASE_URL: 'postgresql://app:' + secret + '@db.example.invalid/crm?sslmode=verify-full',
    SMTP_HOST: 'mail.example.invalid', SMTP_PORT: '587', SMTP_USER: 'sender',
    SMTP_PASSWORD: secret, SMTP_FROM: 'team@example.invalid'
  }
  function check(overrides, valid) {
    const result = spawnSync(process.execPath, ['-e', "require('./dist/config/env.js')"], {
      env: { ...process.env, ...settings, ...overrides, DOTENV_CONFIG_PATH: '.env.nonexistent' },
      encoding: 'utf8', timeout: 5000
    })
    assert.equal(result.status, valid ? 0 : 1)
    assert.ok(!result.stderr.includes(secret))
    if (!valid) assert.match(result.stderr, /Invalid environment configuration/)
  }
  check({}, true)
  for (const invalid of [
    { CLIENT_URL: 'http://example.invalid' }, { JWT_SECRET: 'x'.repeat(64) },
    { DATABASE_URL: settings.DATABASE_URL.replace('verify-full', 'disable') },
    { SMTP_PASSWORD: '' }, { TRUSTED_PROXY_IP: 'true' }, { REMINDER_AHEAD_DAYS: '90' }
  ]) check(invalid, false)
})

test('Health probes are minimal, uncached and use independent server IDs', async () => {
  for (const path of ['live', 'ready']) {
    const response = await fetch('http://localhost:5001/api/health/' + path, {
      headers: { Origin: 'https://other.example.invalid', 'X-Request-Id': 'untrusted' },
      signal: AbortSignal.timeout(5000)
    })
    assert.equal(response.status, 200)
    assert.deepEqual(await response.json(), { success: true })
    assert.equal(response.headers.get('access-control-allow-origin'), null)
    assert.match(response.headers.get('x-request-id'), /^[a-f0-9-]{36}$/)
    assert.match(response.headers.get('cache-control'), /no-store/)
    assert.equal(response.headers.get('x-content-type-options'), 'nosniff')
  }
})
