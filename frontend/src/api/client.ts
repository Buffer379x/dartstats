import type { ApiErrorBody } from './types'

export const API_BASE = '/api/v1'

export class ApiError extends Error {
  /** 0 when the server was not reached. */
  readonly status: number
  readonly code: string
  readonly body: ApiErrorBody | null

  constructor(status: number, code: string, body: ApiErrorBody | null = null) {
    super(code)
    this.name = 'ApiError'
    this.status = status
    this.code = code
    this.body = body
  }

  /** Nothing is wrong with the request itself, it is worth trying again. */
  get isTransient(): boolean {
    return this.status === 0 || this.status === 429 || this.status >= 500
  }
}

type Listener = () => void
/** Counts sign-ins. What was asked for under one says nothing about the session of the next. */
let signIns = 0
export const signedIn = () => void signIns++
const unauthenticatedListeners = new Set<Listener>()

/** Called whenever a request reveals that the session is gone. */
export function onUnauthenticated(listener: Listener): () => void {
  unauthenticatedListeners.add(listener)
  return () => unauthenticatedListeners.delete(listener)
}

function xsrfToken(): string | null {
  const match = document.cookie.match(/(?:^|;\s*)XSRF-TOKEN=([^;]*)/)
  return match ? decodeURIComponent(match[1]) : null
}

/** For what takes the server long with many matches: a backup first, then deleting. */
export const LONG = 180_000

async function send(method: string, path: string, body: unknown, signal?: AbortSignal, patience = 20_000): Promise<Response> {
  const headers: Record<string, string> = { Accept: 'application/json' }
  if (method !== 'GET') {
    const token = xsrfToken()
    if (token) headers['X-XSRF-TOKEN'] = token
  }
  if (body !== undefined) headers['Content-Type'] = 'application/json'
  const timeout = AbortSignal.timeout(patience)
  try {
    return await fetch(API_BASE + path, {
      method,
      headers,
      body: body === undefined ? undefined : JSON.stringify(body),
      credentials: 'same-origin',
      cache: 'no-store',
      signal: signal ? AbortSignal.any([signal, timeout]) : timeout,
    })
  } catch (error) {
    if (signal?.aborted) throw error
    throw new ApiError(0, 'offline')
  }
}

export async function request<T>(method: string, path: string, body?: unknown, signal?: AbortSignal, patience?: number): Promise<T> {
  const asked = signIns
  let response = await send(method, path, body, signal, patience)
  if (response.status === 419) {
    // The CSRF cookie expired. Any GET renews it, then the request is safe to repeat.
    await send('GET', '/session', undefined, signal)
    // Unless somebody else has signed in since: it was not asked for in their name.
    if (asked === signIns) response = await send(method, path, body, signal, patience)
  }
  if (response.status === 204) return undefined as T
  const json = response.headers.get('content-type')?.includes('json')
    ? ((await response.json().catch(() => null)) as unknown)
    : null
  if (!response.ok) {
    const error = (json ?? null) as ApiErrorBody | null
    const fallback = response.status >= 500 ? 'server_error' : 'request_failed'
    const signedOut = response.status === 401 && error?.code !== 'invalid_credentials'
    if (asked === signIns && (signedOut || error?.code === 'account_disabled')) {
      unauthenticatedListeners.forEach((listener) => listener())
    }
    throw new ApiError(response.status, error?.code ?? fallback, error)
  }
  // A captive portal or a wrong server answers 200 with HTML.
  if (json === null) throw new ApiError(0, 'offline')
  return json as T
}

export const get = <T>(path: string, signal?: AbortSignal) => request<T>('GET', path, undefined, signal)
export const post = <T>(path: string, body: unknown = {}, patience?: number) => request<T>('POST', path, body, undefined, patience)
export const put = <T>(path: string, body: unknown = {}) => request<T>('PUT', path, body)
export const patch = <T>(path: string, body: unknown = {}) => request<T>('PATCH', path, body)
export const del = <T = void>(path: string) => request<T>('DELETE', path)

export function query(params: Record<string, string | number | null | undefined>): string {
  const search = new URLSearchParams()
  for (const [key, value] of Object.entries(params)) {
    if (value !== null && value !== undefined && value !== '') search.set(key, String(value))
  }
  const text = search.toString()
  return text ? `?${text}` : ''
}
