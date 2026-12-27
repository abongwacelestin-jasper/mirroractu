/**
 * The MirrorActu API client. The API lives at the same address as the site, under /api/v1
 * (nginx forwards it in production, Vite in development), so sign-in cookies never cross sites.
 */
export class ApiError extends Error {
  status: number
  fields?: { field: string; problem: string }[]
  constructor(message: string, status: number, fields?: { field: string; problem: string }[]) {
    super(message)
    this.status = status
    this.fields = fields
  }
}

const BASE = '/api/v1'

type Options = { method?: string; body?: unknown; timeoutMs?: number; headers?: Record<string, string> }

/**
 * Plain reads that are already on their way. Several parts of a page often ask for the same thing
 * as they appear (the rates, the reader's trends, the edition's headlines); they share one request
 * instead of each sending their own. A read is shared only while it is in flight, never afterwards,
 * so anything asked for after a change still gets a fresh answer.
 */
const inFlight = new Map<string, Promise<unknown>>()

/** Told about every call that succeeded: how readership measurement counts actions (lib/track.ts). Never sees the answer. */
let observer: ((method: string, path: string, body: unknown) => void) | null = null
export const onApiSuccess = (fn: (method: string, path: string, body: unknown) => void) => {
  observer = fn
}

/** Call the API. Throws ApiError with a message fit to show a person. */
export function api<T = any>(path: string, options: Options = {}): Promise<T> {
  const shared = options.body === undefined && (options.method ?? 'GET') === 'GET' && !options.headers
  if (!shared) return send<T>(path, options)
  const pending = inFlight.get(path)
  if (pending) return pending as Promise<T>
  const request = send<T>(path, options).finally(() => inFlight.delete(path))
  inFlight.set(path, request)
  return request
}

async function send<T>(path: string, options: Options): Promise<T> {
  const controller = new AbortController()
  const timer = window.setTimeout(() => controller.abort(), options.timeoutMs ?? 10000)
  let res: Response
  try {
    res = await fetch(BASE + path, {
      method: options.method ?? (options.body === undefined ? 'GET' : 'POST'),
      headers: { ...(options.body === undefined ? {} : { 'Content-Type': 'application/json' }), ...options.headers },
      body: options.body === undefined ? undefined : JSON.stringify(options.body),
      credentials: 'same-origin',
      signal: controller.signal,
    })
  } catch {
    throw new ApiError('We could not reach MirrorActu. Check your connection and try again.', 0)
  } finally {
    window.clearTimeout(timer)
  }
  const succeeded = () => {
    try {
      observer?.(options.method ?? (options.body === undefined ? 'GET' : 'POST'), path, options.body)
    } catch {
      /* counting must never break a call */
    }
  }
  if (res.status === 204) return succeeded(), undefined as T
  const type = res.headers.get('content-type') ?? ''
  const data = type.includes('json') ? await res.json().catch(() => null) : await res.text()
  if (!res.ok) throw new ApiError((data as any)?.error ?? 'Something went wrong. Try again.', res.status, (data as any)?.fields)
  succeeded()
  return data as T
}

/** Whether the API answered when the site started. Forms and live features check this. */
export let apiOnline = false
export const setApiOnline = (on: boolean) => {
  apiOnline = on
}
