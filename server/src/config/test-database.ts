export function assertTestDatabase(databaseUrl: string) {
  let url: URL

  try {
    url = new URL(databaseUrl)
  } catch {
    throw new Error('Invalid test database configuration')
  }

  if (
    !['postgresql:', 'postgres:'].includes(url.protocol) ||
    url.hostname !== 'localhost' ||
    url.port !== '5432' ||
    url.pathname !== '/clientflow_test_db' ||
    url.username !== 'clientflow_test_app' ||
    !url.password ||
    url.password === 'REPLACE_PASSWORD' ||
    url.search !== '?schema=public' ||
    url.hash !== ''
  ) {
    throw new Error(
      'Test environment must use the dedicated local test database'
    )
  }
}
