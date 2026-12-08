const API_URL = import.meta.env.VITE_API_URL ?? 'http://localhost:8060'
const TOKEN_KEY = 'capt-cody-admin-session'

// Kept for this browser tab only: closing the tab signs you out.
export const session = {
  get: () => sessionStorage.getItem(TOKEN_KEY),
  set: (token: string) => sessionStorage.setItem(TOKEN_KEY, token),
  clear: () => sessionStorage.removeItem(TOKEN_KEY),
}

export class ApiError extends Error {
  status: number
  constructor(status: number, message: string) {
    super(message)
    this.status = status
  }
}

type Params = Record<string, string | number | undefined>

function url(path: string, params?: Params) {
  const query = new URLSearchParams()
  for (const [key, value] of Object.entries(params ?? {})) {
    if (value !== undefined && value !== '') query.set(key, String(value))
  }
  const suffix = query.size ? `?${query}` : ''
  return `${API_URL}${path}${suffix}`
}

async function request(path: string, init: RequestInit = {}, params?: Params) {
  const token = session.get()
  let response: Response
  try {
    response = await fetch(url(path, params), {
      ...init,
      headers: {
        ...(init.body ? { 'Content-Type': 'application/json' } : {}),
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
      },
    })
  } catch {
    throw new ApiError(0, 'Cannot reach the server. Is it running?')
  }
  if (response.status === 401 && token) {
    session.clear()
    window.location.assign('/login')
  }
  if (!response.ok) {
    const body = await response.json().catch(() => null)
    const detail = typeof body?.detail === 'string' ? body.detail : 'Something went wrong. Please try again.'
    throw new ApiError(response.status, detail)
  }
  return response
}

export const api = {
  get: async <T>(path: string, params?: Params): Promise<T> => (await request(path, {}, params)).json(),
  post: async <T>(path: string, body?: unknown): Promise<T> => {
    const response = await request(path, { method: 'POST', body: body ? JSON.stringify(body) : undefined })
    return response.status === 204 ? (undefined as T) : response.json()
  },
  put: async <T>(path: string, body: unknown): Promise<T> => (await request(path, { method: 'PUT', body: JSON.stringify(body) })).json(),
  remove: async (path: string): Promise<void> => {
    await request(path, { method: 'DELETE' })
  },
  /** Fetches a CSV with the session attached, then hands it to the browser as a download. */
  download: async (path: string, params?: Params) => {
    const response = await request(path, {}, params)
    const name = /filename="([^"]+)"/.exec(response.headers.get('Content-Disposition') ?? '')?.[1] ?? 'export.csv'
    const link = document.createElement('a')
    link.href = URL.createObjectURL(await response.blob())
    link.download = name
    link.click()
    URL.revokeObjectURL(link.href)
  },
}
