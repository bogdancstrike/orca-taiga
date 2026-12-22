// Taiga's REST API: requests, sessions and paging. Knows nothing about Orca.
import { TaigaError } from './errors'

export type Tokens = { auth: string; refresh: string }
export type TokenStore = {
  load(): Promise<Tokens | null>
  save(tokens: Tokens): Promise<void>
  clear(): Promise<void>
}
export type Fetch = (url: string, init: RequestInit) => Promise<Response>
/** Taiga's JSON is validated where it is mapped, not here. */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export type Json = any

const TIMEOUT_MS = 20_000
const PAGE_SIZE = 500
export const LIST_CAP = 1000

type Options = { method?: 'GET' | 'POST' | 'PATCH'; body?: unknown; token?: string }

async function send(fetcher: Fetch, url: string, { method = 'GET', body, token }: Options): Promise<Response> {
  let response: Response
  try {
    response = await fetcher(url, {
      method,
      // A followed redirect could carry the password or token to another host.
      redirect: 'manual',
      signal: AbortSignal.timeout(TIMEOUT_MS),
      headers: {
        accept: 'application/json',
        ...(body === undefined ? {} : { 'content-type': 'application/json' }),
        ...(token ? { authorization: `Bearer ${token}` } : {})
      },
      body: body === undefined ? undefined : JSON.stringify(body)
    })
  } catch (error) {
    const cause = (error as { cause?: { code?: string } }).cause?.code
    throw new TaigaError('network', cause ?? (error as Error).name)
  }
  if (response.status >= 300 && response.status < 400) throw new TaigaError('redirected')
  return response
}

async function json(response: Response): Promise<Json> {
  try {
    return await response.json()
  } catch {
    throw new TaigaError('not_taiga')
  }
}

function detailOf(body: Json): string | undefined {
  const text = body?._error_message ?? body?.detail ?? (body && typeof body === 'object' ? Object.values(body)[0] : null)
  const value = Array.isArray(text) ? text[0] : text
  return typeof value === 'string' ? value.slice(0, 200) : undefined
}

async function fail(response: Response): Promise<never> {
  const body: Json = await response.json().catch(() => null)
  if (response.status >= 500) throw new TaigaError('server', String(response.status))
  if (response.status === 403) throw new TaigaError('forbidden')
  if (response.status === 404) throw new TaigaError('not_found')
  if (response.status === 400 && body && 'version' in body) throw new TaigaError('conflict')
  throw new TaigaError('rejected', detailOf(body) ?? String(response.status))
}

export async function login(
  api: string,
  username: string,
  password: string,
  fetcher: Fetch = fetch
): Promise<{ tokens: Tokens; userId: number; username: string; fullName: string }> {
  const response = await send(fetcher, `${api}/auth`, {
    method: 'POST',
    body: { type: 'normal', username, password }
  })
  if (response.status === 404 || response.status === 405) throw new TaigaError('not_taiga')
  if (response.status === 400 || response.status === 401) throw new TaigaError('bad_credentials')
  if (!response.ok) return fail(response)
  const body = await json(response)
  if (typeof body?.auth_token !== 'string' || typeof body.refresh !== 'string') throw new TaigaError('not_taiga')
  return {
    tokens: { auth: body.auth_token, refresh: body.refresh },
    userId: body.id,
    username: body.username,
    fullName: body.full_name_display || body.username
  }
}

export class TaigaClient {
  private api: string
  private store: TokenStore
  private fetcher: Fetch
  private refreshing: Promise<Tokens> | null = null

  constructor(api: string, store: TokenStore, fetcher: Fetch = fetch) {
    this.api = api
    this.store = store
    this.fetcher = fetcher
  }

  get(path: string): Promise<Json> {
    return this.request(path, {}).then(json)
  }

  patch(path: string, body: unknown): Promise<Json> {
    return this.request(path, { method: 'PATCH', body }).then(json)
  }

  post(path: string, body: unknown): Promise<Json> {
    return this.request(path, { method: 'POST', body }).then((r) => r.text()).then((text) => (text ? JSON.parse(text) : null))
  }

  /** Every page up to `LIST_CAP`; `truncated` says there was more. */
  async list(path: string): Promise<{ rows: Json[]; truncated: boolean }> {
    const rows: Json[] = []
    for (let page = 1; ; page++) {
      const joiner = path.includes('?') ? '&' : '?'
      const response = await this.request(`${path}${joiner}page_size=${PAGE_SIZE}&page=${page}`, {})
      const batch = await json(response)
      if (!Array.isArray(batch)) throw new TaigaError('not_taiga')
      rows.push(...batch)
      const more = response.headers.has('x-pagination-next')
      if (!more || batch.length === 0) return { rows, truncated: false }
      if (rows.length >= LIST_CAP) return { rows: rows.slice(0, LIST_CAP), truncated: true }
    }
  }

  private async request(path: string, options: Options): Promise<Response> {
    // A refresh in flight already spent the stored pair: wait for the new one.
    const tokens = this.refreshing ? await this.refreshing : await this.store.load()
    if (!tokens) throw new TaigaError('signed_out')
    let response = await send(this.fetcher, this.api + path, { ...options, token: tokens.auth })
    if (response.status === 401) {
      const next = await this.refresh(tokens)
      response = await send(this.fetcher, this.api + path, { ...options, token: next.auth })
      if (response.status === 401) throw new TaigaError('signed_out')
    }
    return response.ok ? response : fail(response)
  }

  /** Refresh tokens are single use, so requests that fail together must share one refresh. */
  private async refresh(used: Tokens): Promise<Tokens> {
    if (this.refreshing) return this.refreshing
    this.refreshing = (async () => {
      const current = await this.store.load()
      if (!current) throw new TaigaError('signed_out')
      // Another request already refreshed after this one was sent.
      if (current.auth !== used.auth) return current
      const response = await send(this.fetcher, `${this.api}/auth/refresh`, {
        method: 'POST',
        body: { refresh: current.refresh }
      })
      if (response.status === 401 || response.status === 400) {
        await this.store.clear()
        throw new TaigaError('signed_out')
      }
      if (!response.ok) return fail(response)
      const body = await json(response)
      const next = { auth: body.auth_token, refresh: body.refresh }
      await this.store.save(next)
      return next
    })().finally(() => {
      this.refreshing = null
    })
    return this.refreshing
  }
}
