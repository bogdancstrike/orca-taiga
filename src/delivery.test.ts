// The whole hand-over with real Git repositories. Only GitHub, Taiga and Orca are stand-ins.
import { execFileSync } from 'node:child_process'
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, symlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { delimiter, join } from 'node:path'
import { afterEach, assert, mockHost, mountWorker, test, type TestWorker } from 'orca/testing'
import type { Answer, Run } from './protocol'
import * as main from './worker'

const realFetch = globalThis.fetch
const realPath = process.env.PATH
let worker: TestWorker | undefined
afterEach(async () => {
  globalThis.fetch = realFetch
  process.env.PATH = realPath
  assert.deepEqual(worker?.refusals, [])
  await worker?.deactivate()
  worker = undefined
})

const KEY = { projectId: 9, type: 'userstory' as const, id: 1 }
const URL = 'https://github.com/acme/shop/pull/7'

async function setUp({ deliver = true, taigaDown = false } = {}) {
  const root = mkdtempSync(join(tmpdir(), 'orca-taiga-test-'))
  const at = (name: string) => join(root, name)
  const sh = (cwd: string, ...args: string[]) => execFileSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@example.com', ...args], { cwd, encoding: 'utf8', stdio: 'pipe' }).trim()
  sh(root, 'init', '-q', '--bare', 'remote.git')
  sh(root, 'init', '-qb', 'main', 'work')
  const work = at('work')
  sh(work, 'commit', '-q', '--allow-empty', '-m', 'start')
  sh(work, 'remote', 'add', 'origin', at('remote.git'))
  sh(work, 'push', '-q', 'origin', 'main')
  sh(work, 'checkout', '-qb', 'tg-42-cards')

  // A stand-in for the GitHub CLI: it records its arguments and remembers the pull request.
  mkdirSync(at('bin'))
  writeFileSync(
    at('bin/gh'),
    `#!/bin/sh
printf '%s\\n' "$*" >> "${at('gh.log')}"
if [ -f "${at('gh.fail')}" ]; then echo "no GitHub remote" >&2; exit 1; fi
if [ "$2" = create ]; then cat > "${at('gh.body')}"; echo "${URL}" > "${at('gh.pr')}"; echo "${URL}"; exit; fi
if [ -f "${at('gh.pr')}" ]; then echo '[{"url":"${URL}"}]'; else echo '[]'; fi
`
  )
  chmodSync(at('bin/gh'), 0o755)
  process.env.PATH = at('bin') + delimiter + realPath

  const taiga = { down: taigaDown, story: { id: 1, ref: 42, subject: 'Saved cards', status: 1, version: 1, is_closed: false, description: '', project_extra_info: { slug: 'acme' } }, comments: [] as string[] }
  globalThis.fetch = (async (input: string, init: RequestInit) => {
    const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status })
    if (taiga.down) return json({}, 500)
    if (init.method === 'PATCH') {
      const { comment, ...fields } = JSON.parse(init.body as string)
      if (fields.version !== taiga.story.version) return json({ version: 'stale' }, 400)
      if (comment) taiga.comments.push(comment)
      Object.assign(taiga.story, fields, { version: taiga.story.version + 1 })
      return json(taiga.story)
    }
    if (input.includes('/history/')) return json(taiga.comments.map((comment, i) => ({ id: i, comment, created_at: '2026-01-01T00:00:00Z', user: { pk: 5, name: 'Ada' } })))
    return json(input.includes('/tasks') ? [] : taiga.story)
  }) as typeof fetch

  const listed = { id: 'w1', kind: 'worktree', name: 'tg-42-cards', projectId: 'p', path: work, branch: 'refs/heads/tg-42-cards', hostId: 'local' }
  let exists = false
  const host = mockHost({
    storage: { session: { address: 'http://t', api: 'http://t/api/v1', userId: 5, username: 'ada', fullName: 'Ada' } },
    secrets: { tokens: JSON.stringify({ auth: 'a', refresh: 'r' }) },
    results: {
      'workspace.list': () => ({ workspaces: exists ? [listed] : [], truncated: false }),
      'workspace.create': () => ((exists = true), { workspaceId: 'w1' }),
      'notifications.show': { delivered: true }
    }
  })
  worker = await mountWorker(main, { host })
  const started = (await worker.request('work.start', { ...KEY, orcaProjectId: 'p', hostId: 'local', baseBranch: 'origin/main', agent: 'claude', instructions: '', moveTo: null, postBranch: false, deliver, draft: true, finishStatus: 4 })) as Answer<{ warnings: string[] }>
  assert.deepEqual(started.ok && started.value.warnings, [])

  const run = async () => ((await worker!.request('work.runs', { projectId: 9 })) as Answer<Run[]> & { ok: true }).value[0]
  return {
    host,
    taiga,
    work,
    at,
    run,
    git: (...args: string[]) => sh(work, ...args),
    gh: () => (existsSync(at('gh.log')) ? readFileSync(at('gh.log'), 'utf8').trim().split('\n') : []),
    remoteBranches: () => sh(at('remote.git'), 'branch', '--format=%(refname:short)').split('\n'),
    commit: (name: string) => {
      writeFileSync(join(work, name), name)
      sh(work, 'add', '.')
      sh(work, 'commit', '-qm', `Add ${name}`)
    },
    report: (text: string) => writeFileSync(join(work, '.orca-taiga/report.md'), text),
    agent: (state: 'working' | 'blocked' | 'done', outcome?: 'success' | 'interruption') =>
      worker!.emit('agent.status.changed', { workspaceId: 'x', workspaceListId: 'w1', paneKey: 'k', state, receivedAt: 1, mainAgent: { state, stateStartedAt: 1, ...(outcome && { outcome }) } }),
    /** Presses the button and waits for the outcome, which arrives later. */
    press: async (options = {}) => {
      await worker!.request('work.deliver', { workspaceId: 'w1', allowDirty: false, withoutPr: false, ...options })
      for (let i = 0; i < 200 && (await run()).state === 'delivering'; i++) await new Promise((r) => setTimeout(r, 25))
      return run()
    }
  }
}

test('a finished agent: branch pushed, pull request opened, Taiga told, card moved', async () => {
  const t = await setUp()
  await t.agent('working')
  assert.equal((await t.run()).state, 'working')
  t.commit('cards.ts')
  t.report('Let shoppers save cards\n\n- Cards are tokenised\n- 4 tests')
  assert.equal(t.git('status', '--porcelain'), '', 'Git must not see the report')
  await t.agent('done', 'success')

  const run = await t.run()
  assert.deepEqual([run.state, run.prUrl, run.message], ['delivered', URL, null])
  assert.deepEqual(t.remoteBranches(), ['main', 'tg-42-cards'])
  assert.equal(t.gh()[1], 'pr create --head tg-42-cards --title Let shoppers save cards --body-file - --base main --draft')
  assert.match(readFileSync(t.at('gh.body'), 'utf8'), /tokenised[\s\S]*\[#42 Saved cards\]\(http:\/\/t\/project\/acme\/us\/42\)/)
  assert.deepEqual(t.taiga.comments, [`**Pull request:** ${URL}\n\n**Let shoppers save cards**\n\n- Cards are tokenised\n- 4 tests`])
  assert.equal(t.taiga.story.status, 4)

  // It answers a question afterwards: nothing is sent twice.
  await t.agent('working')
  await t.agent('done', 'success')
  assert.deepEqual([(await t.run()).state, t.taiga.comments.length], ['delivered', 1])

  // A second round updates the same pull request.
  await t.agent('working')
  t.commit('fix.ts')
  t.report('Handle expired cards\n\nFixed after review.')
  await t.agent('done', 'success')
  assert.equal(t.gh().filter((line) => line.startsWith('pr create')).length, 1)
  assert.equal(t.taiga.comments.length, 2)
  assert.equal(t.git('rev-parse', 'HEAD'), execFileSync('git', ['rev-parse', 'tg-42-cards'], { cwd: t.at('remote.git'), encoding: 'utf8' }).trim())
})

test('an agent that only asks a question publishes nothing', async () => {
  const t = await setUp()
  t.commit('half.ts')
  await t.agent('blocked')
  assert.equal((await t.run()).state, 'waiting')
  await t.agent('done', 'success')
  assert.equal((await t.run()).state, 'stopped')
  t.report('Not really done')
  await t.agent('working')
  await t.agent('done', 'interruption')
  assert.equal((await t.run()).state, 'stopped')
  assert.deepEqual([t.remoteBranches(), t.gh(), t.taiga.comments], [['main'], [], []])

  // The person can still send what is there.
  assert.equal((await t.press()).state, 'delivered')
  assert.equal(t.taiga.comments.length, 1)
})

test('uncommitted files stop a delivery before anything leaves the computer', async () => {
  const t = await setUp()
  t.commit('a.ts')
  writeFileSync(join(t.work, 'forgotten.ts'), 'x')
  t.report('Done')
  await t.agent('done', 'success')
  const run = await t.run()
  assert.equal(run.state, 'failed')
  assert.match(run.message as string, /1 changed file is not committed/)
  assert.deepEqual([t.remoteBranches(), t.taiga.comments], [['main'], []])
  assert.equal((await t.press({ allowDirty: true })).state, 'delivered')
})

test('a failure is reported, and trying again repeats no finished step', async () => {
  const t = await setUp()
  t.commit('a.ts')
  t.report('Done')
  writeFileSync(t.at('gh.fail'), '')
  await t.agent('done', 'success')
  assert.match((await t.run()).message as string, /no GitHub remote/)
  assert.deepEqual(t.taiga.comments, [])
  // Not on GitHub: the branch is reported instead.
  assert.equal((await t.press({ withoutPr: true })).state, 'delivered')
  assert.deepEqual(t.taiga.comments, ['**Branch:** `tg-42-cards`\n\n**Done**'])
})

test('nothing is pushed while Taiga is down or from main', async () => {
  const t = await setUp()
  t.commit('a.ts')
  t.report('Done')
  t.taiga.down = true
  assert.equal((await t.press()).state, 'failed')
  t.taiga.down = false
  t.git('checkout', '-q', 'main')
  t.git('merge', '-q', 'tg-42-cards')
  assert.match((await t.press()).message as string, /The work is on main/)
  assert.deepEqual([t.remoteBranches(), t.gh()], [['main'], []])
})

test('a report that links to another file is not published', async () => {
  const t = await setUp()
  t.commit('a.ts')
  writeFileSync(t.at('secret'), 'private key')
  symlinkSync(t.at('secret'), join(t.work, '.orca-taiga/report.md'))
  await t.agent('done', 'success')
  assert.equal((await t.run()).state, 'stopped')
  assert.deepEqual(t.taiga.comments, [])
})

test('without automatic delivery the state is followed and nothing is sent', async () => {
  const t = await setUp({ deliver: false })
  t.commit('a.ts')
  t.report('Done')
  await t.agent('done', 'success')
  assert.deepEqual([(await t.run()).state, t.remoteBranches(), t.taiga.comments], ['stopped', ['main'], []])
})
