/**
 * Thin fetch wrapper around the FocusLens API.
 *
 * It owns two things the rest of the app should not think about:
 *   - attaching the JWT to every request;
 *   - turning a non-2xx response into an Error carrying the server's message.
 */

const API_URL = (import.meta.env.VITE_API_URL ?? 'http://localhost:8000').replace(/\/$/, '')
const TOKEN_KEY = 'focuslens.token'

export function getToken(): string | null {
  return localStorage.getItem(TOKEN_KEY)
}

export function setToken(token: string): void {
  localStorage.setItem(TOKEN_KEY, token)
}

export function clearToken(): void {
  localStorage.removeItem(TOKEN_KEY)
}

export class ApiError extends Error {
  constructor(
    message: string,
    public readonly status: number,
  ) {
    super(message)
    this.name = 'ApiError'
  }
}

type RequestOptions = {
  method?: 'GET' | 'POST' | 'PATCH' | 'PUT' | 'DELETE'
  body?: unknown
  signal?: AbortSignal
}

async function readErrorMessage(response: Response): Promise<string> {
  try {
    const data = await response.json()
    const detail = (data as { detail?: unknown }).detail
    if (typeof detail === 'string') return detail
    if (Array.isArray(detail) && detail.length > 0) {
      // Pydantic validation errors arrive as a list of objects.
      const first = detail[0] as { msg?: string; loc?: string[] }
      const field = first.loc?.slice(1).join('.')
      return field ? `${field}: ${first.msg ?? 'is not valid'}` : (first.msg ?? 'Invalid input.')
    }
  } catch {
    /* fall through to the generic message */
  }
  return `Request failed (${response.status}).`
}

export async function apiRequest<T>(path: string, options: RequestOptions = {}): Promise<T> {
  const { method = 'GET', body, signal } = options
  const headers: Record<string, string> = { Accept: 'application/json' }

  const token = getToken()
  if (token) headers.Authorization = `Bearer ${token}`
  if (body !== undefined) headers['Content-Type'] = 'application/json'

  const response = await fetch(`${API_URL}/api${path}`, {
    method,
    headers,
    signal,
    body: body === undefined ? undefined : JSON.stringify(body),
  })

  if (response.status === 401) {
    clearToken()
    throw new ApiError('Your session has expired. Please sign in again.', 401)
  }

  if (!response.ok) {
    throw new ApiError(await readErrorMessage(response), response.status)
  }

  if (response.status === 204) return undefined as T
  return (await response.json()) as T
}

/** Absolute URL for endpoints the browser downloads directly, such as the CSV export. */
export function apiUrl(path: string): string {
  return `${API_URL}/api${path}`
}

export { API_URL }
