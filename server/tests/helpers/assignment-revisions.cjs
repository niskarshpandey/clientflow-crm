// Retain the revision observed by each test. Parallel writes capture the same
// revision before either response arrives. No request is retried.
function withAssignmentRevisions(request) {
  const revisions = new Map()
  return async (method, path, actor, workspaceId, data) => {
    if (!path.endsWith('/assignments')) return request(method, path, actor, workspaceId, data)
    const key = workspaceId + path
    const payload = method === 'PUT'
      ? { expectedRevision: revisions.get(key) ?? '0'.repeat(64), ...data }
      : data
    const result = await request(method, path, actor, workspaceId, payload)
    if (result.status === 200) {
      require('node:assert/strict').match(result.body.revision, /^[a-f0-9]{64}$/)
      revisions.set(key, result.body.revision)
    }
    return result
  }
}

module.exports = { withAssignmentRevisions }
