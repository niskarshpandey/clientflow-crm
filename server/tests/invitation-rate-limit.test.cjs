const test = require('node:test')
const assert = require('node:assert/strict')
const express = require('express')
const { randomUUID } = require('node:crypto')

const {
  requireInvitationRateLimitContext,
  invitationUserLimiter,
  invitationWorkspaceLimiter
} = require(
  '../dist/middlewares/invitation-rate-limit.middleware.js'
)

test('Invitation rate limiting and quota isolation', async () => {
  const app = express()

  // Synthetic identities for this isolated test server only.
  app.use((req, res, next) => {
    res.locals.userId = req.get('X-Test-User')
    res.locals.workspaceId = req.get('X-Test-Workspace')
    next()
  })

  app.post(
    '/invitations',
    requireInvitationRateLimitContext,
    invitationUserLimiter,
    invitationWorkspaceLimiter,
    (req, res) => {
      if (req.get('X-Test-Invalid') === 'true') {
        return res.status(400).json({
          success: false
        })
      }

      return res.status(201).json({
        success: true
      })
    }
  )

  const server = await new Promise((resolve, reject) => {
    const instance = app.listen(
      0,
      '127.0.0.1',
      () => resolve(instance)
    )

    instance.once('error', reject)
  })

  const base =
    `http://127.0.0.1:${server.address().port}`

  async function request(user, workspace, invalid = false) {
    const headers = {}

    if (user) headers['X-Test-User'] = user

    if (workspace) {
      headers['X-Test-Workspace'] = workspace
    }

    if (invalid) {
      headers['X-Test-Invalid'] = 'true'
    }

    const response = await fetch(
      `${base}/invitations`,
      {
        method: 'POST',
        headers,
        signal: AbortSignal.timeout(10000)
      }
    )

    return {
      status: response.status,
      headers: response.headers,
      body: await response.json()
    }
  }

  let passed = 0

  function pass(label) {
    passed++
    console.log(`PASS: ${label}`)
  }

  try {
    const userA = randomUUID()
    const userB = randomUUID()
    const userC = randomUUID()

    const workspaceA = randomUUID()
    const workspaceB = randomUUID()

    assert.equal(
      (await request(null, workspaceA)).status,
      401
    )

    pass('Missing authentication rejected')

    assert.equal(
      (await request(userA, null)).status,
      403
    )

    pass('Missing workspace context rejected')

    for (let i = 0; i < 30; i++) {
      assert.equal(
        (await request(userA, workspaceA)).status,
        201
      )
    }

    pass('First 30 administrator requests allowed')

    const blocked = await request(userA, workspaceA)

    assert.equal(blocked.status, 429)
    assert.equal(blocked.body.success, false)
    assert.ok(blocked.headers.get('retry-after'))
    assert.ok(blocked.headers.get('ratelimit'))

    pass('Administrator limit and response headers verified')

    assert.equal(
      (await request(userA, workspaceB)).status,
      429
    )

    pass('Workspace switching cannot bypass user quota')

    for (let i = 0; i < 30; i++) {
      assert.equal(
        (await request(userB, workspaceA)).status,
        201
      )
    }

    pass('Independent administrator quota verified')

    assert.equal(
      (await request(userC, workspaceA)).status,
      429
    )

    pass('Shared workspace limit enforced')

    assert.equal(
      (await request(userC, workspaceB)).status,
      201
    )

    pass('Independent workspace quota verified')

    const invalidUser = randomUUID()
    const invalidWorkspace = randomUUID()

    for (let i = 0; i < 30; i++) {
      assert.equal(
        (
          await request(
            invalidUser,
            invalidWorkspace,
            true
          )
        ).status,
        400
      )
    }

    assert.equal(
      (
        await request(
          invalidUser,
          invalidWorkspace
        )
      ).status,
      429
    )

    pass('Invalid requests count toward rate limit')

    const concurrentUser = randomUUID()
    const concurrentWorkspace = randomUUID()

    const results = await Promise.all(
      Array.from(
        { length: 35 },
        () => request(
          concurrentUser,
          concurrentWorkspace
        )
      )
    )

    assert.equal(
      results.filter(r => r.status === 201).length,
      30
    )

    assert.equal(
      results.filter(r => r.status === 429).length,
      5
    )

    pass('Concurrent requests respect administrator quota')

    assert.equal(passed, 10)

    console.log(
      `Rate limit scenarios passed: ${passed}/10`
    )
  } finally {
    await new Promise((resolve, reject) => {
      server.close(error =>
        error ? reject(error) : resolve()
      )
    })
  }
})
