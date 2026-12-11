const configuredApiUrl = (
  import.meta.env.VITE_API_URL || ''
).replace(/\/+$/, '')

const isTestEnvironment = import.meta.env.MODE === 'test'

if (
  isTestEnvironment &&
  configuredApiUrl !== 'http://localhost:5001/api'
) {
  throw new Error('Invalid isolated test API configuration')
}

const API_URL = isTestEnvironment
  ? 'http://localhost:5001/api'
  : configuredApiUrl || (import.meta.env.PROD ? '/api' : 'http://localhost:5000/api')

export class ApiError extends Error {
  readonly status: number
  readonly code?: string
  readonly retryAfterSeconds?: number

  constructor(
    message: string,
    status: number,
    code?: string,
    retryAfterSeconds?: number
  ) {
    super(message)
    this.name = 'ApiError'
    this.status = status
    this.code = code
    this.retryAfterSeconds = retryAfterSeconds
  }
}

export async function apiRequest<T>(
  endpoint: string,
  options: RequestInit = {},
  token?: string
): Promise<T> {
  const headers = new Headers(options.headers)

  if (options.body && !headers.has('Content-Type')) {
    headers.set('Content-Type', 'application/json')
  }

  if (token) {
    headers.set('Authorization', `Bearer ${token}`)
  }

  let response: Response

  try {
    response = await fetch(`${API_URL}${endpoint}`, {
      ...options,
      headers
    })
  } catch {
    throw new ApiError(
      'Unable to connect to the server. Please try again.',
      0
    )
  }

  const result = await response.json().catch(() => null)

  if (!response.ok) {
    throw new ApiError(
      result?.message || 'Something went wrong',
      response.status,
      typeof result?.code === 'string'
        ? result.code
        : undefined,
      typeof result?.retryAfterSeconds === 'number' &&
        Number.isFinite(result.retryAfterSeconds) &&
        result.retryAfterSeconds > 0
        ? Math.ceil(result.retryAfterSeconds)
        : undefined
    )
  }

  if (!result) {
    throw new ApiError('Invalid server response', response.status)
  }

  return result as T
}


export function workspaceRequest<T>(
  workspaceId: string,
  endpoint: string,
  options: RequestInit,
  token: string
): Promise<T> {
  if (
    !workspaceId ||
    !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(workspaceId)
  ) {
    throw new ApiError('Valid workspace selection required', 400)
  }

  if (!token) {
    throw new ApiError('Authentication required', 401)
  }

  const headers = new Headers(options.headers)

  headers.set('X-Workspace-Id', workspaceId)

  return apiRequest<T>(
    endpoint,
    {
      ...options,
      headers,
    },
    token
  )
}
