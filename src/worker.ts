// Runs in Node beside Orca. Everything that needs the network, secrets or Orca's workspaces is here;
// the panel only sends requests and draws the answers. Tokens never leave this file's process.
import { execFile } from 'node:child_process'
import { mkdtemp, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import type { OrcaWorkerApi } from 'orca/worker'
import { PROMPT_MAX, contextBlock, filePrompt, fullPrompt, shortenedPrompt, workspaceName } from './launch'
import { isBranchName, isLinkComment, isPrUrl, linkComment, readLinks } from './links'
import type { Answer, Api, ItemDetail, ItemKey, ItemList, ItemType, Session, StartInput, StartResult, WorkContext } from './protocol'
import { TaigaClient, login, type Json, type TokenStore } from './taiga/client'
import { TaigaError } from './taiga/errors'
import { ENDPOINT, mapComments, mapItem, mapProject, mapProjectRef } from './taiga/map'
import { parseAddress } from './taiga/url'

type StoredSession = Session & { api: string }
type CreateParams = { projectId: string; hostId: string; name: string; open: boolean; baseBranch?: string; agent?: string; prompt?: string }
type SavedWorkspace = { id: string; name: string }

export default function activate(orca: OrcaWorkerApi): void {
  const tokens: TokenStore = {
    async load() {
      const raw = await orca.secrets.get('tokens')
      return raw ? JSON.parse(raw) : null
    },
    // One value, so a crash can never leave an old token beside a new one.
    save: (pair) => orca.secrets.set('tokens', JSON.stringify(pair)),
    clear: () => orca.secrets.delete('tokens')
  }

  // One client per server: it shares a token refresh between requests that run together.
  let client: { api: string; taiga: TaigaClient } | null = null

  const session = async () => (await orca.storage.get('session')) as StoredSession | null

  async function connect(): Promise<{ taiga: TaigaClient; me: StoredSession }> {
    const me = await session()
    if (!me) throw new TaigaError('signed_out')
    if (client?.api !== me.api) client = { api: me.api, taiga: new TaigaClient(me.api, tokens) }
    return { taiga: client.taiga, me }
  }

  function handle<K extends keyof Api>(name: K, run: (input: Api[K]['input']) => Promise<Api[K]['output']>): void {
    const answer = async (input: Api[K]['input']): Promise<Answer<Api[K]['output']>> => {
      try {
        return { ok: true, value: await run(input) }
      } catch (error) {
        const code = error instanceof TaigaError ? error.code : 'unexpected'
        const message = error instanceof Error ? error.message : String(error)
        orca.log(`${name}: ${code}: ${message}`)
        return { ok: false, code, message }
      }
    }
    orca.panels.handle(name, answer as never)
  }

  // Session

  handle('session.get', async () => {
    const me = await session()
    const lastAddress = ((await orca.storage.get('lastAddress')) as string | null) ?? ''
    if (!me || !(await tokens.load())) return { session: null, lastAddress }
    return { session: publicSession(me), lastAddress }
  })

  handle('session.login', async ({ address, username, password }) => {
    const { web, api } = parseAddress(address)
    const result = await login(api, username.trim(), password)
    await tokens.save(result.tokens)
    const me: StoredSession = { address: web, api, userId: result.userId, username: result.username, fullName: result.fullName }
    client = null
    await orca.storage.set('session', me)
    await orca.storage.set('lastAddress', web)
    return publicSession(me)
  })

  handle('session.logout', async () => {
    client = null
    await tokens.clear()
    await orca.storage.delete('session')
    return null
  })

  // Reading

  handle('projects.list', async () => {
    const { taiga, me } = await connect()
    const { rows } = await taiga.list(`/projects?member=${me.userId}`)
    return rows.map(mapProjectRef).sort((a, b) => a.name.localeCompare(b.name))
  })

  handle('project.get', async ({ projectId }) => {
    const { taiga } = await connect()
    const raw = await taiga.get(`/projects/${projectId}`)
    const [lanes, sprints] = await Promise.all([
      raw.is_kanban_activated ? taiga.list(`/swimlanes?project=${projectId}`) : { rows: [] },
      raw.is_backlog_activated ? taiga.list(`/milestones?project=${projectId}`) : { rows: [] }
    ])
    return mapProject(raw, lanes.rows, sprints.rows)
  })

  async function items(type: ItemType, query: string): Promise<ItemList> {
    const { taiga } = await connect()
    const { rows, truncated } = await taiga.list(`/${ENDPOINT[type].rest}?${query}`)
    return { items: rows.map((row) => mapItem(type, row)), truncated }
  }

  handle('view.list', ({ projectId, view }) => {
    const project = `project=${projectId}`
    if (view === 'kanban') return items('userstory', `${project}&status__is_archived=false&order_by=kanban_order`)
    if (view === 'backlog') return items('userstory', `${project}&milestone=null&order_by=backlog_order`)
    return items(view === 'issues' ? 'issue' : 'epic', project)
  })

  handle('view.sprint', async ({ projectId, sprintId }) => {
    const query = `project=${projectId}&milestone=${sprintId}`
    const [stories, tasks, issues] = await Promise.all([
      items('userstory', `${query}&order_by=sprint_order`),
      items('task', query),
      items('issue', query)
    ])
    return {
      stories: stories.items,
      tasks: tasks.items,
      issues: issues.items,
      truncated: stories.truncated || tasks.truncated || issues.truncated
    }
  })

  const workspaceKey = (me: StoredSession, { type, id }: Pick<ItemKey, 'type' | 'id'>) => `workspace:${me.api}:${type}:${id}`

  async function detail({ projectId, type, id }: ItemKey): Promise<ItemDetail> {
    const { taiga, me } = await connect()
    const at = ENDPOINT[type]
    const none: ItemList = { items: [], truncated: false }
    const [raw, history, children, saved] = await Promise.all([
      taiga.get(`/${at.rest}/${id}`),
      taiga.get(`/history/${at.history}/${id}?type=comment`),
      type === 'userstory'
        ? items('task', `project=${projectId}&user_story=${id}`)
        : type === 'epic'
          ? items('userstory', `project=${projectId}&epic=${id}`)
          : none,
      orca.storage.get(workspaceKey(me, { type, id })) as Promise<SavedWorkspace | null>
    ])
    const comments = mapComments(history ?? [])
    const workspace = saved && (await orca.host.call('workspace.list')).workspaces.find((w) => w.id === saved.id)
    return {
      ...mapItem(type, raw),
      version: raw.version,
      description: raw.description ?? '',
      url: `${me.address}/project/${raw.project_extra_info.slug}/${at.web}/${raw.ref}`,
      sprintName: raw.milestone_name ?? null,
      children: children.items,
      parent: parentOf(type, raw),
      comments: comments.filter((c) => !isLinkComment(c.text)),
      links: readLinks(comments),
      workspace: workspace ? { id: workspace.id, name: workspace.name } : null
    }
  }

  handle('item.get', detail)

  // Writing

  handle('item.update', async ({ version, status, assignee, comment, ...key }) => {
    const { taiga } = await connect()
    const path = `/${ENDPOINT[key.type].rest}/${key.id}`
    const change: Record<string, unknown> = { version }
    if (status !== undefined) change.status = status
    if (comment?.trim()) change.comment = comment.trim()
    if (assignee !== undefined) {
      change.assigned_to = assignee
      if (key.type === 'userstory') {
        // Stories can have several people: swap the main one and keep the rest.
        const raw = await taiga.get(path)
        const others: number[] = (raw.assigned_users ?? []).filter((id: number) => id !== raw.assigned_to && id !== assignee)
        change.assigned_users = assignee === null ? [] : [assignee, ...others]
      }
    }
    await taiga.patch(path, change)
    return detail(key)
  })

  async function postLink(key: ItemKey, kind: 'branch' | 'pr', value: string): Promise<void> {
    const { taiga } = await connect()
    const path = `/${ENDPOINT[key.type].rest}/${key.id}`
    const { version } = await taiga.get(path)
    await taiga.patch(path, { version, comment: linkComment({ kind, value }) })
  }

  handle('item.link', async ({ kind, value, ...key }) => {
    const text = value.trim()
    if (kind === 'branch' && !isBranchName(text)) throw new TaigaError('rejected', 'not a valid branch name')
    if (kind === 'pr' && !isPrUrl(text)) throw new TaigaError('rejected', 'enter the full https:// address of the pull request')
    const current = await detail(key)
    if (current.links.some((link) => link.kind === kind && link.value === text)) return current
    await postLink(key, kind, text)
    return detail(key)
  })

  handle('item.findPr', async (key) => {
    const item = await detail(key)
    const { workspaces } = await orca.host.call('workspace.list')
    const branches = new Set(item.links.filter((l) => l.kind === 'branch').map((l) => l.value))
    const local = workspaces.filter(
      (w) => w.branch && (w.hostId === 'local' || w.hostId === null) && (w.id === item.workspace?.id || branches.has(w.branch))
    )
    for (const workspace of local) {
      const url = await pullRequestOf(workspace.path, workspace.branch as string)
      if (url) return { url }
    }
    return { url: null }
  })

  // Starting work

  handle('work.context', async (): Promise<WorkContext> => {
    const [{ projects }, { workspaces }, focused] = await Promise.all([
      orca.host.call('project.list'),
      orca.host.call('workspace.list'),
      orca.host.call('workspace.readContext')
    ])
    return {
      projects: projects
        .filter((p) => p.kind === 'git' && !p.hidden)
        .map((p) => ({ id: p.id, hostId: p.hostId ?? 'local', name: p.name })),
      currentProjectId: workspaces.find((w) => w.id === focused?.workspaceId)?.projectId ?? null,
      currentBranch: focused?.branch || null
    }
  })

  type Created = { workspaceId: string; name: string | null; branch: string | null; agentError?: Error }

  /**
   * Answers once the worktree exists. `workspace.create` itself waits for the project's setup and for
   * the agent to take its prompt, which can be minutes if the agent first asks to log in or to trust
   * the folder. A failure after that point is posted to the panel.
   */
  function createWorkspace(params: CreateParams, before: Set<string>, marker: string): Promise<Created> {
    const find = async (id?: string) => {
      const { workspaces } = await orca.host.call('workspace.list')
      return workspaces.find((w) => (id ? w.id === id : !before.has(w.id) && w.projectId === params.projectId && w.name.includes(marker)))
    }
    return new Promise((resolve, reject) => {
      let answered = false
      const answer = (created: Created) => {
        answered = true
        resolve(created)
      }
      orca.host.call('workspace.create', params).then(
        async ({ workspaceId }) => {
          if (answered) return
          const made = await find(workspaceId).catch(() => undefined)
          answer({ workspaceId, name: made?.name ?? null, branch: made?.branch ?? null })
        },
        async (error: Error) => {
          if (answered) {
            orca.log(`work.start: agent: ${error.message}`)
            return orca.panels.post('work.agentFailed', { message: agentFailed(error) })
          }
          // The agent can fail after the worktree exists. Keep what was made and say what went wrong.
          const made = await find().catch(() => undefined)
          if (made) answer({ workspaceId: made.id, name: made.name, branch: made.branch, agentError: error })
          else {
            answered = true
            reject(error)
          }
        }
      )
      const poll = async () => {
        if (answered) return
        const made = await find().catch(() => undefined)
        if (answered) return
        if (made?.branch) answer({ workspaceId: made.id, name: made.name, branch: made.branch })
        else setTimeout(poll, 500)
      }
      if (params.agent) setTimeout(poll, 500)
    })
  }

  handle('work.start', async (input: StartInput): Promise<StartResult> => {
    const key: ItemKey = { projectId: input.projectId, type: input.type, id: input.id }
    const { me } = await connect()
    const item = await detail(key)
    const warnings: string[] = []
    const name = workspaceName(item)
    const before = new Set((await orca.host.call('workspace.list')).workspaces.map((w) => w.id))
    const params: CreateParams = {
      projectId: input.orcaProjectId,
      hostId: input.hostId,
      name,
      open: true,
      ...(input.baseBranch.trim() && { baseBranch: input.baseBranch.trim() }),
      ...(input.agent && { agent: input.agent, prompt: await promptFor(item, input) })
    }

    const created = await createWorkspace(params, before, `tg-${item.ref}`)
    const { workspaceId } = created
    if (created.agentError) warnings.push(agentFailed(created.agentError))
    await orca.storage.set(workspaceKey(me, key), { id: workspaceId, name: created.name ?? name })
    const branch = created.branch?.replace(/^refs\/heads\//, '') ?? null

    const attempt = async (what: string, run: () => Promise<unknown>) => {
      try {
        await run()
      } catch (error) {
        warnings.push(`${what}: ${(error as Error).message}`)
      }
    }
    if (input.postBranch && branch) await attempt('The branch was not posted to Taiga', () => postLink(key, 'branch', branch))
    if (input.moveTo !== null && input.moveTo !== item.status) {
      await attempt('The status was not changed', async () => {
        const { taiga } = await connect()
        const path = `/${ENDPOINT[key.type].rest}/${key.id}`
        const { version } = await taiga.get(path)
        await taiga.patch(path, { version, status: input.moveTo })
      })
    }
    return { workspaceId, branch, warnings }
  })

  handle('work.open', async ({ workspaceId }) => {
    await orca.host.call('workspace.open', { workspaceId })
    return null
  })
}

const agentFailed = (error: Error): string => `The workspace was created, but the agent did not start: ${error.message}`

const publicSession = ({ address, userId, username, fullName }: StoredSession): Session => ({ address, userId, username, fullName })

function parentOf(type: ItemType, raw: Json): ItemDetail['parent'] {
  const story = type === 'task' ? raw.user_story_extra_info : null
  if (story) return { type: 'userstory', id: story.id, ref: story.ref, subject: story.subject }
  const epic = type === 'userstory' ? raw.epics?.[0] : null
  return epic ? { type: 'epic', id: epic.id, ref: epic.ref, subject: epic.subject } : null
}

async function promptFor(item: ItemDetail, { hostId, instructions }: StartInput): Promise<string> {
  const whole = fullPrompt(item, instructions)
  if (whole.length <= PROMPT_MAX) return whole
  if (hostId !== 'local') return shortenedPrompt(item, instructions)
  // mkdtemp makes a folder only this user can open, under a name nobody can prepare in advance.
  const file = join(await mkdtemp(join(tmpdir(), 'orca-taiga-')), `tg-${item.ref}.md`)
  await writeFile(file, contextBlock(item), { mode: 0o600 })
  return filePrompt(item, instructions, file)
}

/** Asks the GitHub CLI. Not installed, not signed in or not a GitHub repository all mean "none found". */
function pullRequestOf(cwd: string, branch: string): Promise<string | null> {
  const name = branch.replace(/^refs\/heads\//, '')
  const args = ['pr', 'list', '--head', name, '--state', 'all', '--limit', '1', '--json', 'url']
  return new Promise((resolve) => {
    execFile('gh', args, { cwd, timeout: 15_000 }, (error, stdout) => {
      if (error) return resolve(null)
      try {
        const url = JSON.parse(stdout)[0]?.url
        resolve(typeof url === 'string' && isPrUrl(url) ? url : null)
      } catch {
        resolve(null)
      }
    })
  })
}
