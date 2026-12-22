import { execFileSync } from 'node:child_process'
import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, assert, hostError, mockHost, mountWorker, test, type TestWorker } from 'orca/testing'
import { PROMPT_MAX } from './launch'
import type { Answer, StartInput, StartResult } from './protocol'
import * as main from './worker'

/** A repository with one commit, standing in for the worktree Orca would make. */
const repo = mkdtempSync(join(tmpdir(), 'orca-taiga-test-'))
const git = (...args: string[]) => execFileSync('git', args, { cwd: repo, encoding: 'utf8' }).trim()
git('init', '-qb', 'me/tg-42-saved-cards')
git('-c', 'user.name=t', '-c', 'user.email=t@example.com', 'commit', '-q', '--allow-empty', '-m', 'start')

const realFetch = globalThis.fetch
let worker: TestWorker | undefined
afterEach(async () => {
  globalThis.fetch = realFetch
  assert.deepEqual(worker?.refusals, [])
  await worker?.deactivate()
  worker = undefined
})

/** A tiny Taiga holding one story; records what is written to it. */
function fakeTaiga(description = '## Acceptance criteria\n- It works') {
  const story = { id: 1, ref: 42, subject: 'Saved cards', status: 1, version: 1, assigned_to: null as number | null, assigned_users: [7], description, project_extra_info: { slug: 'acme' } }
  const comments: { id: string; comment: string; created_at: string; user: { name: string } }[] = []
  const patches: Record<string, unknown>[] = []
  globalThis.fetch = (async (input: string, init: RequestInit) => {
    const { pathname } = new URL(input)
    const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status })
    if (init.method === 'PATCH') {
      const body = JSON.parse(init.body as string)
      if (body.version !== story.version) return json({ version: 'stale' }, 400)
      patches.push(body)
      if (body.comment) comments.push({ id: String(comments.length), comment: body.comment, created_at: '2026-01-01T00:00:00Z', user: { name: 'Ada' } })
      Object.assign(story, { ...body, version: story.version + 1 })
      return json(story)
    }
    if (pathname.includes('/history/')) return json(comments)
    if (pathname.endsWith('/tasks')) return json([])
    if (pathname.endsWith('/userstories/1')) return json(story)
    return json({}, 404)
  }) as typeof fetch
  return { story, patches }
}

const signedIn = {
  storage: { session: { address: 'http://t', api: 'http://t/api/v1', userId: 5, username: 'ada', fullName: 'Ada' } },
  secrets: { tokens: JSON.stringify({ auth: 'a', refresh: 'r' }) }
}
const made = { id: 'w1', kind: 'worktree', name: 'tg-42-saved-cards', projectId: 'p', path: repo, branch: 'refs/heads/me/tg-42-saved-cards', hostId: 'local' }
const input: StartInput = { projectId: 9, type: 'userstory', id: 1, orcaProjectId: 'p', hostId: 'local', baseBranch: '', agent: 'claude', instructions: '', moveTo: 2, postBranch: true, deliver: false, draft: false, finishStatus: null }

async function mountOn(create: (params: unknown) => unknown) {
  let exists = false
  const host = mockHost({
    ...signedIn,
    results: {
      'workspace.list': () => ({ workspaces: exists ? [made] : [], truncated: false }),
      'workspace.create': (params: unknown) => {
        exists = true
        return create(params)
      }
    }
  })
  worker = await mountWorker(main, { host })
  return host
}
const start = async (fields: Partial<StartInput> = {}) => (await worker!.request('work.start', { ...input, ...fields })) as Answer<StartResult>
const params = (host: Awaited<ReturnType<typeof mountOn>>) => host.callsOf('workspace.create')[0] as Record<string, string>

test('starting work creates the workspace, posts the branch and moves the story', async () => {
  const taiga = fakeTaiga()
  const host = await mountOn(() => ({ workspaceId: 'w1' }))
  assert.deepEqual(await start(), { ok: true, value: { workspaceId: 'w1', branch: 'me/tg-42-saved-cards', warnings: [] } })
  assert.equal(params(host).name, 'tg-42-saved-cards')
  assert.match(params(host).prompt, /Acceptance criteria:\n- It works/)
  assert.deepEqual(taiga.patches.map(({ version: _, ...rest }) => rest), [{ comment: '**Branch:** `me/tg-42-saved-cards`' }, { status: 2 }])
  const reread = (await worker!.request('item.get', { projectId: 9, type: 'userstory', id: 1 })) as Answer<{ workspace: unknown; links: unknown; comments: unknown[] }>
  assert.ok(reread.ok)
  assert.deepEqual([reread.value.workspace, reread.value.links, reread.value.comments], [{ id: 'w1', name: made.name }, [{ kind: 'branch', value: 'me/tg-42-saved-cards' }], []])
})

test('keeps the workspace when only the agent failed', async () => {
  fakeTaiga()
  await mountOn(() => {
    throw hostError('action_failed', 'claude is not installed')
  })
  const answer = await start({ moveTo: null, postBranch: false })
  assert.ok(answer.ok)
  assert.equal(answer.value.workspaceId, 'w1')
  assert.match(answer.value.warnings[0], /claude is not installed/)
})

test('answers while the agent is still starting, and reports a late failure', async () => {
  const taiga = fakeTaiga()
  let failAgent = (_: Error) => {}
  await mountOn(() => new Promise((_, reject) => (failAgent = reject)))
  // The kit's request() resolves only when no host call is pending, so look at the effects instead:
  // the story moves while the agent is still starting, and a late failure is posted, not answered.
  const pending = start()
  for (let i = 0; i < 100 && taiga.story.status !== 2; i++) await new Promise((r) => setTimeout(r, 20))
  assert.equal(taiga.story.status, 2)
  assert.ok(!JSON.stringify(worker!.posts).includes('agentFailed'))
  failAgent(hostError('action_failed', 'not logged in'))
  assert.deepEqual(await pending, { ok: true, value: { workspaceId: 'w1', branch: 'me/tg-42-saved-cards', warnings: [] } })
  assert.match(JSON.stringify(worker!.posts), /work.agentFailed.*not logged in/)
})

test('reports a workspace that could not be created', async () => {
  const taiga = fakeTaiga()
  const host = mockHost({
    ...signedIn,
    results: {
      'workspace.list': { workspaces: [], truncated: false },
      'workspace.create': () => {
        throw hostError('action_failed', 'no such branch')
      }
    }
  })
  worker = await mountWorker(main, { host })
  const answer = await start({ baseBranch: 'nope' })
  assert.ok(!answer.ok)
  assert.match(answer.message, /no such branch/)
  assert.equal(taiga.patches.length, 0)
})

test('a long story goes to a private file here, and is shortened for another host', async () => {
  fakeTaiga('x'.repeat(9000))
  const { readFile, stat } = await import('node:fs/promises')
  const host = await mountOn(() => ({ workspaceId: 'w1' }))
  await start()
  const { prompt } = params(host)
  assert.ok(prompt.length <= PROMPT_MAX)
  const file = prompt.trim().split('\n').at(-1) as string
  assert.ok((await readFile(file, 'utf8')).includes('x'.repeat(9000)))
  assert.equal((await stat(file)).mode & 0o777, 0o600)
  await worker?.deactivate()

  const remote = await mountOn(() => ({ workspaceId: 'w1' }))
  await start({ hostId: 'ssh:box' })
  assert.match(params(remote).prompt, /shortened/)
  assert.ok(params(remote).prompt.length <= PROMPT_MAX)
})

test('a change made by someone else is reported, not overwritten', async () => {
  const taiga = fakeTaiga()
  await mountOn(() => ({}))
  taiga.story.version = 8
  const answer = (await worker!.request('item.update', { projectId: 9, type: 'userstory', id: 1, version: 1, status: 3 })) as Answer<unknown>
  assert.equal(answer.ok, false)
  assert.equal(!answer.ok && answer.code, 'conflict')
  assert.equal(taiga.story.status, 1)
})

test('assigning a story keeps the other people on it', async () => {
  const taiga = fakeTaiga()
  await mountOn(() => ({}))
  await worker!.request('item.update', { projectId: 9, type: 'userstory', id: 1, version: 1, assignee: 5 })
  assert.deepEqual(taiga.patches[0].assigned_users, [5, 7])
})

test('no answer or log line contains a token', async () => {
  fakeTaiga()
  await mountOn(() => ({}))
  const session = await worker!.request('session.get', null)
  await worker!.request('item.get', { projectId: 9, type: 'issue', id: 404 })
  assert.ok(!/"(auth|refresh|api)"/.test(JSON.stringify(session)))
  assert.ok(!worker!.logs.join().includes('Bearer'))
})

test('a tick changes one line of the newest text, whoever edited the rest', async () => {
  const taiga = fakeTaiga('Intro\r\n- [ ] One\r\n- [ ] Two')
  await mountOn(() => ({}))
  taiga.story.description = 'New line above\r\nIntro\r\n- [ ] One\r\n- [ ] Two'
  taiga.story.version = 5
  const key = { projectId: 9, type: 'userstory' as const, id: 1 }
  assert.ok(((await worker!.request('item.check', { ...key, line: 2, raw: '- [ ] Two', checked: true })) as Answer<unknown>).ok)
  assert.equal(taiga.story.description, 'New line above\r\nIntro\r\n- [ ] One\r\n- [x] Two')
  const gone = (await worker!.request('item.check', { ...key, line: 2, raw: '- [ ] Three', checked: true })) as Answer<unknown>
  assert.equal(!gone.ok && gone.code, 'conflict')
})

test('an edit sends only the fields that were given', async () => {
  const taiga = fakeTaiga()
  await mountOn(() => ({}))
  await worker!.request('item.update', { projectId: 9, type: 'userstory', id: 1, version: 1, subject: ' New ', tags: ['iOS', 'ios', ' '], blocked: true })
  assert.deepEqual(taiga.patches, [{ version: 1, subject: 'New', tags: ['ios'], is_blocked: true }])
})
