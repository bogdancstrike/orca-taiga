// Follows the agents the plugin started. When one finishes, its branch is pushed, a pull request is
// opened, and Taiga is told, all as the person who is logged in. The agent never sees a Taiga token.
import { lstat, mkdir, readFile, rename, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import type { OrcaWorkerApi } from 'orca/worker'
import * as git from './git'
import type { ItemKey, ItemType, Run } from './protocol'
import { REPORT_DIR, REPORT_FILE, RUN_LABEL, deliveryComment, parseReport, publicRun, pullRequestBody, readEvent, type AgentEvent, type Report, type SavedRun } from './runs'

const KEEP = 200
const HEARTBEAT_MS = 20_000

export type DeliverOptions = { allowDirty?: boolean; withoutPr?: boolean }

/** The parts of Taiga a delivery needs, always for the account that is logged in now. */
export type Taiga = {
  account(): Promise<{ api: string; userId: number }>
  comments(key: ItemKey): Promise<string[]>
  comment(key: ItemKey, text: string): Promise<void>
  /** Leaves an item alone that someone already closed. */
  move(key: ItemKey, status: number): Promise<void>
}

export type NewRun = Omit<SavedRun, 'state' | 'message' | 'prUrl' | 'updatedAt' | 'startedAt' | 'startSha' | 'deliveredSha'>

export function createDelivery(orca: OrcaWorkerApi, taiga: Taiga) {
  // Every change goes through one queue: an agent event and a button press can arrive together.
  let queue: Promise<unknown> = Promise.resolve()
  const running = new Map<string, Promise<void>>()

  const load = async () => ((await orca.storage.get('runs')) ?? {}) as unknown as Record<string, SavedRun>

  function change(edit: (runs: Record<string, SavedRun>) => SavedRun | null): Promise<SavedRun | null> {
    const next = queue.then(async () => {
      const runs = await load()
      const changed = edit(runs)
      if (!changed) return null
      const newest = Object.entries(runs).sort(([, a], [, b]) => b.updatedAt - a.updatedAt).slice(0, KEEP)
      await orca.storage.set('runs', Object.fromEntries(newest) as never)
      await orca.panels.post('work.changed', { run: publicRun(changed) })
      return changed
    })
    queue = next.catch(() => {})
    return next
  }

  const patch = (workspaceId: string, fields: Partial<SavedRun>) =>
    change((runs) => {
      const run = runs[workspaceId]
      if (!run) return null
      return (runs[workspaceId] = { ...run, message: null, ...fields, updatedAt: Date.now() })
    })

  // A delivery that was cut off when Orca closed would otherwise look busy for ever.
  const recovered = (async () => {
    for (const run of Object.values(await load())) {
      if (run.state === 'delivering') await patch(run.workspaceId, { state: 'failed', message: 'Orca closed during the delivery. Try again; finished steps are not repeated.' })
    }
  })().catch((error: Error) => orca.log(`runs: ${error.message}`))

  async function notify(run: SavedRun, text: string): Promise<void> {
    await orca.host.call('notifications.show', { title: `#${run.ref} ${run.subject}`.slice(0, 100), body: text.slice(0, 200) }).catch(() => {})
  }

  async function begin(run: NewRun): Promise<void> {
    await recovered
    let startSha: string | null = null
    if (run.local) {
      startSha = await git.headOf(run.path)
      await mkdir(join(run.path, REPORT_DIR), { recursive: true })
      await writeFile(join(run.path, REPORT_DIR, '.gitignore'), '*\n')
    }
    const now = Date.now()
    await change((runs) => (runs[run.workspaceId] = { ...run, startSha, deliveredSha: null, state: 'working', message: null, prUrl: null, startedAt: now, updatedAt: now }))
  }

  const reportPath = (run: SavedRun) => join(run.path, REPORT_DIR, REPORT_FILE)

  async function readReport(run: SavedRun): Promise<Report | null> {
    const file = reportPath(run)
    // Its text gets published, so a link to some other file is not followed.
    const info = await lstat(file).catch(() => null)
    if (!info?.isFile() || info.size > 200_000) return null
    return parseReport(await readFile(file, 'utf8'), run.subject)
  }

  async function onAgentEvent(event: AgentEvent): Promise<void> {
    await recovered
    const runs = await load()
    const run = runs[event.workspaceListId ?? ''] ?? runs[event.workspaceId ?? '']
    if (!run || running.has(run.workspaceId)) return
    const what = readEvent(event)
    if (what === 'working' || what === 'waiting') {
      if (run.state === what) return
      await patch(run.workspaceId, { state: what })
      if (what === 'waiting') await notify(run, 'The agent needs your answer.')
      return
    }
    if (what === 'finished' && run.deliver && (await readReport(run))) return deliver(run.workspaceId)
    if (run.state === 'delivered' || run.state === 'failed' || run.state === 'stopped') return
    if (run.prUrl && run.deliveredSha === (await git.headOf(run.path).catch(() => null))) {
      // A question answered after the pull request: nothing new to send.
      return void (await patch(run.workspaceId, { state: 'delivered' }))
    }
    await patch(run.workspaceId, {
      state: 'stopped',
      message: !run.deliver ? null : what === 'stopped' ? 'It was interrupted or failed.' : 'It ended its turn without a report. It may be asking you something.'
    })
    if (run.deliver) await notify(run, 'The agent stopped before it was finished.')
  }

  function deliver(workspaceId: string, options: DeliverOptions = {}): Promise<void> {
    const current = running.get(workspaceId)
    if (current) return current
    const work = (async () => {
      // Orca stops a worker it believes idle, and a push can be slow. A call to Orca counts as activity.
      const beat = setInterval(() => void orca.storage.get('session').catch(() => {}), HEARTBEAT_MS)
      try {
        const run = await patch(workspaceId, { state: 'delivering' })
        if (!run) throw new Error('This workspace was not started from Taiga.')
        const done = await perform(run, options)
        await patch(workspaceId, { state: 'delivered', ...done })
        await notify(run, done.prUrl ? 'Pull request ready, and Taiga updated.' : 'Reported to Taiga.')
      } catch (error) {
        const message = (error as Error).message
        orca.log(`deliver: ${message}`)
        const failed = await patch(workspaceId, { state: 'failed', message })
        if (failed) await notify(failed, `${RUN_LABEL.failed}: ${message}`)
      } finally {
        clearInterval(beat)
        running.delete(workspaceId)
      }
    })()
    running.set(workspaceId, work)
    return work
  }

  async function perform(run: SavedRun, { allowDirty, withoutPr }: DeliverOptions): Promise<Pick<SavedRun, 'prUrl' | 'deliveredSha' | 'message'>> {
    if (!run.local) throw new Error('Pull requests can only be opened for repositories on this computer.')
    // Checked before anything leaves this computer.
    const me = await taiga.account()
    if (me.api !== run.api || me.userId !== run.userId) throw new Error('This work was started with another Taiga account. Log in with that one, then try again.')
    const said = await taiga.comments(run.key)

    const work = await git.inspect(run.path, run.startSha)
    if (work.dirty > 0 && !allowDirty) {
      throw new Error(`${work.dirty} changed ${work.dirty === 1 ? 'file is' : 'files are'} not committed. Commit them, or deliver without them.`)
    }
    const written = await readReport(run)
    if (work.commits === 0 && !written) throw new Error('There are no commits to deliver yet.')
    const report = written ?? { title: run.subject, summary: await git.commitList(run.path, run.startSha as string) }

    let prUrl: string | null = null
    if (work.commits > 0) {
      if (!work.remote) throw new Error('The repository has no Git remote to push to.')
      const base = git.baseName(run.baseBranch, work.remote)
      if ((await git.protectedBranches(run.path, work.remote, base)).has(work.branch)) {
        throw new Error(`The work is on ${work.branch}. Move it to its own branch first.`)
      }
      await git.push(run.path, work.remote, work.branch)
      if (!withoutPr) {
        prUrl =
          (await git.findPullRequest(run.path, work.branch, 'open')) ??
          (await git.createPullRequest(run.path, { branch: work.branch, base, title: report.title, body: pullRequestBody(report, run), draft: run.draft }))
        // Kept at once: if Taiga fails next, the panel can still link to it.
        await patch(run.workspaceId, { prUrl })
      }
    }

    const text = deliveryComment(report, prUrl, work.commits > 0 ? work.branch : null)
    if (!said.some((comment) => comment.trim() === text.trim())) await taiga.comment(run.key, text)
    let message: string | null = work.commits === 0 ? 'No code changes, so there is no pull request.' : null
    if (run.finishStatus !== null && work.commits > 0) {
      await taiga.move(run.key, run.finishStatus).catch((error: Error) => {
        message = `The status was not changed: ${error.message}`
      })
    }
    // The next report is a new one.
    if (written) await rename(reportPath(run), join(run.path, REPORT_DIR, 'report-delivered.md'))
    return { prUrl: prUrl ?? run.prUrl, deliveredSha: work.head, message }
  }

  /** The newest run of each item for this account. */
  async function list(projectId?: number): Promise<Run[]> {
    await recovered
    const me = await taiga.account()
    const newest = new Map<string, SavedRun>()
    for (const run of Object.values(await load())) {
      if (run.api !== me.api || run.userId !== me.userId || (projectId !== undefined && run.key.projectId !== projectId)) continue
      const at = `${run.type}:${run.id}`
      if ((newest.get(at)?.startedAt ?? -1) < run.startedAt) newest.set(at, run)
    }
    return [...newest.values()].map(publicRun)
  }

  const find = async (type: ItemType, id: number): Promise<Run | null> => (await list()).find((run) => run.type === type && run.id === id) ?? null

  async function itemOf(workspaceId: string): Promise<(ItemKey & { ref: number; subject: string }) | null> {
    const me = await taiga.account()
    const run = (await load())[workspaceId]
    return run && run.api === me.api && run.userId === me.userId ? { ...run.key, ref: run.ref, subject: run.subject } : null
  }

  /** The workspace exists but its agent did not start. */
  const agentDied = (workspaceId: string, message: string) => patch(workspaceId, { state: 'stopped', message })

  return { begin, itemOf, agentDied, onAgentEvent, deliver, list, find }
}
