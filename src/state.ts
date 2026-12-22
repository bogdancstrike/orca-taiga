// The panel's state and everything that changes it. Components only read atoms and call these.
import { atom, plugin, read, set, update } from 'orca'
import { NO_FILTERS, defaultSprint, type Filters } from './board'
import { DEFAULT_INSTRUCTIONS } from './launch'
import type { Api, ItemDetail, ItemKey, ItemList, ItemType, Project, ProjectRef, Session, SprintContent, ViewId, WorkContext } from './protocol'

export type Notice = { tone: 'danger' | 'warning' | 'success'; text: string; retry?: () => void }
export type StartForm = {
  context: WorkContext
  orcaProjectId: string
  baseBranch: string
  agent: string
  instructions: string
  moveTo: string
  postBranch: boolean
}

/** `undefined` until the worker answered. */
export const session = atom<Session | null | undefined>(undefined)
export const notice = atom<Notice | null>(null)
export const busy = atom(false)

export const address = atom('')
export const username = atom('')
export const password = atom('')

export const projects = atom<ProjectRef[] | null>(null)
export const project = atom<Project | null>(null)
export const projectId = atom<number | null>('projectId', null, { persist: 'plugin' })
export const view = atom<ViewId>('view', 'kanban', { persist: 'plugin' })
export const filters = atom<Filters>('filters', NO_FILTERS, { persist: 'plugin' })
export const layout = atom<'board' | 'list'>('layout', 'board', { persist: 'plugin' })
export const lane = atom<number | null>(null)
export const sprintId = atom<number | null>(null)
export const list = atom<ItemList | null>(null)
export const sprint = atom<SprintContent | null>(null)
/** How many cards each group draws; grows with "Show more". */
export const shown = atom<Record<string, number>>({})

/** Opened items, last on top, so Back returns to the parent. */
export const trail = atom<{ type: ItemType; id: number }[]>([])
export const detail = atom<ItemDetail | null>(null)
export const comment = atom('')
export const prUrl = atom('')
export const start = atom<StartForm | null>(null)

class RequestError extends Error {
  code: string
  constructor(code: string, message: string) {
    super(message)
    this.code = code
  }
}

async function ask<K extends keyof Api>(name: K, input: Api[K]['input'], timeoutMs = 60_000): Promise<Api[K]['output']> {
  const answer = (await plugin.request(name as string, input as never, { timeoutMs })) as unknown as
    | { ok: true; value: Api[K]['output'] }
    | { ok: false; code: string; message: string }
  if (answer.ok) return answer.value
  throw new RequestError(answer.code, answer.message)
}

function report(error: unknown, retry?: () => void): void {
  const { code, message } = error as RequestError
  if (code === 'signed_out') {
    set(session, null)
    set(trail, [])
    set(detail, null)
  }
  set(notice, { tone: 'danger', text: message, retry: code === 'signed_out' ? undefined : retry })
}

/** Runs one user action at a time, with the spinner on and errors shown. */
async function action(run: () => Promise<void>, onError?: (error: RequestError) => void | Promise<void>): Promise<void> {
  if (read(busy)) return
  set(busy, true)
  set(notice, null)
  try {
    await run()
  } catch (error) {
    report(error)
    await onError?.(error as RequestError)
  } finally {
    set(busy, false)
  }
}

// Answers can arrive out of order when the person switches quickly; only the newest load counts.
let listLoad = 0
let itemLoad = 0

export async function restore(): Promise<void> {
  try {
    const answer = await ask('session.get', null)
    set(address, answer.lastAddress)
    set(session, answer.session)
    if (answer.session) await loadProjects()
  } catch (error) {
    if (read(session) === undefined) set(session, null)
    report(error, () => void restore())
  }
}

export const logIn = () =>
  action(async () => {
    const input = { address: read(address), username: read(username), password: read(password) }
    const next = await ask('session.login', input)
    set(password, '')
    set(address, next.address)
    // Project ids and member filters belong to one server and one account.
    set(projectId, null)
    set(filters, NO_FILTERS)
    set(projects, null)
    set(project, null)
    set(session, next)
    await loadProjects()
  })

export const logOut = () =>
  action(async () => {
    await ask('session.logout', null)
    set(session, null)
    set(projects, null)
    set(project, null)
    set(trail, [])
    set(detail, null)
  })

async function loadProjects(): Promise<void> {
  const found = await ask('projects.list', null)
  set(projects, found)
  const wanted = found.find((p) => p.id === read(projectId)) ?? found[0]
  if (wanted) await loadProject(wanted.id)
}

async function loadProject(id: number): Promise<void> {
  const ticket = ++listLoad
  set(projectId, id)
  try {
    const next = await ask('project.get', { projectId: id })
    if (ticket !== listLoad) return
    set(project, next)
    if (!next.views.includes(read(view)) && next.views[0]) set(view, next.views[0])
    if (!next.swimlanes.some((l) => l.id === read(lane))) set(lane, null)
    if (!next.sprints.some((s) => s.id === read(sprintId))) set(sprintId, defaultSprint(next.sprints, today())?.id ?? null)
    await loadView()
  } catch (error) {
    if (ticket === listLoad) report(error, () => void loadProject(id))
  }
}

export function chooseProject(id: number): void {
  if (id === read(projectId)) return
  set(notice, null)
  set(project, null)
  clearView()
  // Members, statuses and priorities differ between projects; "me" and the search do not.
  update(filters, (f) => ({ ...NO_FILTERS, text: f.text, assignee: /^\d+$/.test(f.assignee) ? 'any' : f.assignee }))
  void loadProject(id)
}

function clearView(): void {
  set(list, null)
  set(sprint, null)
  set(shown, {})
}

async function loadView(): Promise<void> {
  const current = read(project)
  const id = read(sprintId)
  const which = read(view)
  if (!current) return
  const ticket = ++listLoad
  try {
    if (which === 'sprint') {
      const content = id === null ? null : await ask('view.sprint', { projectId: current.id, sprintId: id })
      if (ticket === listLoad) set(sprint, content)
    } else {
      const content = await ask('view.list', { projectId: current.id, view: which })
      if (ticket === listLoad) set(list, content)
    }
  } catch (error) {
    if (ticket === listLoad) report(error, () => void loadView())
  }
}

export function chooseView(next: ViewId): void {
  if (next === read(view)) return
  set(view, next)
  clearView()
  void loadView()
}

export function chooseSprint(id: number): void {
  set(sprintId, id)
  clearView()
  void loadView()
}

export const refresh = () =>
  action(async () => {
    const open = read(trail).at(-1)
    if (open) return loadItem(open)
    const id = read(projectId)
    await (id === null ? loadProjects() : loadProject(id))
  })

// Items

const keyOf = (item: { type: ItemType; id: number }): ItemKey => ({ projectId: read(projectId) as number, type: item.type, id: item.id })

async function loadItem(item: { type: ItemType; id: number }): Promise<void> {
  const ticket = ++itemLoad
  try {
    const next = await ask('item.get', keyOf(item))
    if (ticket === itemLoad) set(detail, next)
  } catch (error) {
    if (ticket === itemLoad) report(error, () => void loadItem(item))
  }
}

function show(item: { type: ItemType; id: number }): void {
  set(detail, null)
  set(start, null)
  set(comment, '')
  set(prUrl, '')
  set(notice, null)
  void loadItem(item)
}

export function openItem(item: { type: ItemType; id: number }): void {
  update(trail, (t) => [...t, { type: item.type, id: item.id }])
  show(item)
}

export function back(): void {
  const rest = read(trail).slice(0, -1)
  set(trail, rest)
  const previous = rest.at(-1)
  if (previous) return show(previous)
  itemLoad++
  set(detail, null)
  set(start, null)
  set(notice, null)
  // The list may show an old status or assignee.
  void loadView()
}

const change = (fields: { status?: number; assignee?: number | null; comment?: string }) => {
  const item = read(detail)
  if (!item) return
  return action(
    async () => {
      const next = await ask('item.update', { ...keyOf(item), version: item.version, ...fields })
      if (isOpen(item)) set(detail, next)
      if (fields.comment) set(comment, '')
    },
    (error) => (error.code === 'conflict' ? loadItem(item) : undefined)
  )
}

const isOpen = (item: { type: ItemType; id: number }): boolean => {
  const top = read(trail).at(-1)
  return top?.id === item.id && top.type === item.type
}

export const setStatus = (status: number) => change({ status })
export const setAssignee = (assignee: number | null) => change({ assignee })
export const addComment = () => (read(comment).trim() ? change({ comment: read(comment) }) : undefined)

export const link = (kind: 'branch' | 'pr', value: string) =>
  action(async () => {
    const item = read(detail)
    if (!item) return
    const next = await ask('item.link', { ...keyOf(item), kind, value })
    if (isOpen(item)) set(detail, next)
    if (kind === 'pr') set(prUrl, '')
  })

export const linkCurrentBranch = async () => {
  const { currentBranch } = await ask('work.context', null).catch(() => ({ currentBranch: null }))
  if (currentBranch) return link('branch', currentBranch.replace(/^refs\/heads\//, ''))
  set(notice, { tone: 'warning', text: 'The focused workspace has no Git branch.' })
}

export const findPr = () =>
  action(async () => {
    const item = read(detail)
    if (!item) return
    const { url } = await ask('item.findPr', keyOf(item))
    if (url) set(prUrl, url)
    else set(notice, { tone: 'warning', text: 'No pull request found for the linked branches on this computer. Paste its address instead.' })
  })

// Start work

export const openStart = () =>
  action(async () => {
    const context = await ask('work.context', null)
    const preferred = context.projects.find((p) => p.id === context.currentProjectId) ?? context.projects[0]
    set(start, {
      context,
      orcaProjectId: preferred?.id ?? '',
      baseBranch: '',
      agent: 'claude',
      instructions: DEFAULT_INSTRUCTIONS,
      moveTo: 'keep',
      postBranch: true
    })
  })

export const editStart = (fields: Partial<StartForm>) => update(start, (form) => form && { ...form, ...fields })

export const startWork = () =>
  action(async () => {
    const item = read(detail)
    const form = read(start)
    const target = form?.context.projects.find((p) => p.id === form.orcaProjectId)
    if (!item || !form || !target) return
    const result = await ask(
      'work.start',
      {
        ...keyOf(item),
        orcaProjectId: target.id,
        hostId: target.hostId,
        baseBranch: form.baseBranch,
        agent: form.agent === 'none' ? '' : form.agent,
        instructions: form.instructions,
        moveTo: form.moveTo === 'keep' ? null : Number(form.moveTo),
        postBranch: form.postBranch
      },
      120_000
    )
    set(start, null)
    set(
      notice,
      result.warnings.length > 0
        ? { tone: 'warning', text: result.warnings.join(' ') }
        : { tone: 'success', text: `Workspace ready${result.branch ? ` on ${result.branch}` : ''}.` }
    )
    if (isOpen(item)) await loadItem(item)
  })

export const openWorkspace = (workspaceId: string) =>
  action(async () => {
    await ask('work.open', { workspaceId })
  })

/** The local calendar day, as Taiga writes sprint dates. */
export function today(): string {
  const now = new Date()
  return [now.getFullYear(), now.getMonth() + 1, now.getDate()].map((n) => String(n).padStart(2, '0')).join('-')
}
