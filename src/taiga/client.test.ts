import { assert, test } from 'orca/testing'
import { TaigaClient, login, type Fetch, type Tokens } from './client'
import { isInsecure, parseAddress } from './url'

const reply = (status: number, body: unknown, headers: Record<string, string> = {}) => new Response(JSON.stringify(body), { status, headers })
const store = (tokens: Tokens | null) => {
  const s = { tokens, saves: 0 }
  return {
    s,
    load: async () => s.tokens,
    save: async (t: Tokens) => {
      s.tokens = t
      s.saves++
    },
    clear: async () => {
      s.tokens = null
    }
  }
}
const code = (expected: string) => (error: unknown) => (error as { code: string }).code === expected
const bearer = (init: RequestInit) => (init.headers as Record<string, string>).authorization

test('accepts the ways people write an address', () => {
  assert.equal(parseAddress('taiga.example.com').api, 'https://taiga.example.com/api/v1')
  assert.equal(parseAddress('localhost:9000').api, 'http://localhost:9000/api/v1')
  assert.equal(parseAddress('https://x.org/taiga/').api, 'https://x.org/taiga/api/v1')
  assert.equal(parseAddress('https://x.org/taiga/api/v1/').web, 'https://x.org/taiga')
  assert.equal(parseAddress('http://x.org/project/acme/kanban').web, 'http://x.org')
  assert.equal(parseAddress('https://tree.taiga.io/project/a').api, 'https://api.taiga.io/api/v1')
  for (const bad of ['', 'ftp://x.org', 'https://user:pw@x.org', 'http://']) assert.throws(() => parseAddress(bad), code('bad_address'))
})

test('warns about plain http except on this computer', () => {
  assert.equal(isInsecure('http://taiga.example.com'), true)
  assert.equal(isInsecure('http://localhost:9000'), false)
  assert.equal(isInsecure('https://taiga.example.com'), false)
  assert.equal(isInsecure('http://localhost.evil.com'), true)
})

test('login failures say what is wrong', async () => {
  const at = (r: Response): Fetch => async () => r
  await assert.rejects(login('u', 'a', 'b', at(reply(401, {}))), code('bad_credentials'))
  await assert.rejects(login('u', 'a', 'b', at(new Response('<html>', { status: 200 }))), code('not_taiga'))
  await assert.rejects(login('u', 'a', 'b', at(reply(404, {}))), code('not_taiga'))
  await assert.rejects(login('u', 'a', 'b', at(new Response(null, { status: 301 }))), code('redirected'))
  await assert.rejects(
    login('u', 'a', 'b', async () => {
      throw new TypeError('fetch failed')
    }),
    code('network')
  )
})

test('requests that expire together share one refresh', async () => {
  const s = store({ auth: 'old', refresh: 'r1' })
  let refreshes = 0
  const client = new TaigaClient('http://t', s, async (url, init) => {
    if (url.endsWith('/auth/refresh')) {
      refreshes++
      assert.deepEqual(JSON.parse(init.body as string), { refresh: 'r1' })
      return reply(200, { auth_token: 'new', refresh: 'r2' })
    }
    return bearer(init) === 'Bearer new' ? reply(200, { ok: url }) : reply(401, {})
  })
  const answers = await Promise.all([client.get('/a'), client.get('/b'), client.get('/c')])
  assert.equal(answers.length, 3)
  assert.equal(refreshes, 1)
  assert.deepEqual(s.s.tokens, { auth: 'new', refresh: 'r2' })
})

test('a rejected refresh ends the session', async () => {
  const s = store({ auth: 'old', refresh: 'r1' })
  const client = new TaigaClient('http://t', s, async () => reply(401, {}))
  await assert.rejects(client.get('/a'), code('signed_out'))
  assert.equal(s.s.tokens, null)
})

test('a server error while refreshing keeps the session', async () => {
  const s = store({ auth: 'old', refresh: 'r1' })
  const client = new TaigaClient('http://t', s, async (url) => (url.endsWith('refresh') ? reply(502, {}) : reply(401, {})))
  await assert.rejects(client.get('/a'), code('server'))
  assert.deepEqual(s.s.tokens, { auth: 'old', refresh: 'r1' })
})

test('reads every page and says when a list was cut', async () => {
  const pages = (count: number): Fetch => async (url) => {
    const page = Number(new URL(url).searchParams.get('page'))
    const rows = Array.from({ length: 500 }, (_, i) => page * 1000 + i)
    return reply(200, rows, page < count ? { 'x-pagination-next': 'more' } : {})
  }
  const read = (count: number) => new TaigaClient('http://t', store({ auth: 'a', refresh: 'r' }), pages(count)).list('/x?project=1')
  assert.deepEqual([(await read(2)).rows.length, (await read(2)).truncated], [1000, false])
  assert.deepEqual([(await read(3)).rows.length, (await read(3)).truncated], [1000, true])
})

test('a stale version is a conflict, other refusals keep their reason', async () => {
  const client = (r: () => Response) => new TaigaClient('http://t', store({ auth: 'a', refresh: 'r' }), async () => r())
  await assert.rejects(client(() => reply(400, { version: 'not valid' })).patch('/x', {}), code('conflict'))
  await assert.rejects(client(() => reply(400, { status: ['Bad status'] })).patch('/x', {}), /Bad status/)
  await assert.rejects(client(() => reply(403, {})).patch('/x', {}), code('forbidden'))
})
