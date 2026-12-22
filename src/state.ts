// The panel's state and everything that changes it. Components only read atoms and call these.
import { atom, plugin, read, set, update } from './ui/store'
import { NO_FILTERS, applyMove, defaultSprint, repositoryFor, statusLike, type Filters, type Move, type Place } from './board'
import { toggle } from './checklist'
import { DEFAULT_INSTRUCTIONS } from './launch'
import type { Api, Item, ItemChange, ItemDetail, ItemKey, ItemList, ItemType, Project, ProjectRef, Run, Session, SprintContent, ViewId, WorkContext } from './protocol'

export type Notice = { tone: 'danger' | 'warning' | 'success'; text: string; retry?: () => void }
export type StartForm = {
  context: WorkContext
  /** Empty until it is known or chosen: an agent must never start in a guessed repository. */
  orcaProjectId: string
  /** Use this repository for the whole Taiga project from now on. */
  remember: boolean
  baseBranch: string
  agent: string
  instructions: string
  moveTo: string
  postBranch: boolean
  deliver: boolean
  draft: boolean
  finishStatus: string
}
type StartChoices = Pick<StartForm, 'agent' | 'moveTo' | 'postBranch' | 'deliver' | 'draft' | 'finishStatus'>
export type EditForm = { subject: string; description: string; tags: string; blocked: boolean; blockedNote: string }
export type NewForm = {
  type: 'userstory' | 'task' | 'issue'
  subject: string
  description: string
  status: number | null
  swimlane: number | null
  mine: boolean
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
/** The item the focused workspace was started for. */
export const here = atom<Api['work.here']['output']>(null)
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
/** The last choices per project and item type, so the form is filled in next time. */
const startChoices = atom<Record<string, StartChoices>>('startChoices', {}, { persist: 'plugin' })
/** Which Orca repository a Taiga project, or one item, is worked on in. */
const repositories = atom<Record<string, string>>('repositories', {}, { persist: 'plugin' })
export const edit = atom<EditForm | null>(null)
export const newItem = atom<NewForm | null>(null)
export const newTask = atom('')
/** The comment being rewritten, or about to be deleted. */
export const editedComment = atom<{ id: string; text: string } | null>(null)
export const doomedComment = atom<string | null>(null)
/** The newest agent run of each item, by `type:id`. */
export const runs = atom<Record<string, Run>>({})

class RequestError extends Error {
  code: string
  constructor(code: string, message: string) {
    super(message)
    this.code = code
  }
}

async function ask<K extends keyof Api>(name: K, input: Api[K]['input'], timeoutMs = 60_000): Promise<Api[K]['output']> {
  const answer = (await plugin().request(name as string, input as never, { timeoutMs })) as unknown as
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
    if (answer.session) await Promise.all([loadProjects(), loadHere()])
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
  set(newItem, null)
}

async function loadView(): Promise<void> {
  const current = read(project)
  const id = read(sprintId)
  const which = read(view)
  if (!current) return
  const ticket = ++listLoad
  void loadRuns(current.id)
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

export async function loadHere(): Promise<void> {
  set(here, read(session) ? await ask('work.here', null).catch(() => null) : null)
}

/** Opens the focused workspace's item, in whichever project it is. */
export function openHere(): void {
  const item = read(here)
  if (!item) return
  if (item.projectId !== read(projectId)) chooseProject(item.projectId)
  openItem(item)
}

async function loadRuns(id: number): Promise<void> {
  // Only badges depend on it, so a failure is not worth a message.
  const found = await ask('work.runs', { projectId: id }).catch(() => null)
  if (found && read(projectId) === id) set(runs, Object.fromEntries(found.map((run) => [`${run.type}:${run.id}`, run])))
}

/** The worker says an agent's state changed. */
export function runChanged(run: Run): void {
  update(runs, (all) => ({ ...all, [`${run.type}:${run.id}`]: run }))
  void loadHere()
  const item = read(detail)
  if (!item || item.type !== run.type || item.id !== run.id) return
  // Shown at once; a finished delivery also left a comment and maybe a new status.
  set(detail, { ...item, run })
  if (run.state === 'delivered') void loadItem(item)
}

/** Moves a card right away and puts it back if Taiga refuses. */
export async function moveCard(item: Item, change: Move, spot?: Place): Promise<void> {
  const current = read(project)
  if (!current) return
  const statuses = current.statuses[item.type]
  const place = (items: Item[]) => (items.some((i) => i.id === item.id) ? applyMove(items, item, statuses, change, spot) : items)
  // In a sprint or a story the order means something else, so the card stays where it is.
  const inPlace = (items: Item[]) => items.map((i) => (i.type === item.type && i.id === item.id ? applyMove([], i, statuses, change)[0] : i))
  set(notice, null)
  update(list, (l) => l && { ...l, items: read(view) === 'kanban' ? place(l.items) : inPlace(l.items) })
  update(sprint, (c) => c && { ...c, stories: inPlace(c.stories), tasks: inPlace(c.tasks), issues: inPlace(c.issues) })
  update(detail, (d) => d && { ...d, children: inPlace(d.children) })
  try {
    if (spot) {
      await ask('item.drop', { projectId: current.id, id: item.id, status: change.status ?? item.status, swimlane: change.swimlane === undefined ? item.swimlane : change.swimlane, ...spot })
    } else await ask('item.move', { projectId: current.id, type: item.type, id: item.id, ...change })
    // Taiga closes a story when its last task closes, and the other way round.
    if (item.type === 'task') await (read(detail) ? loadItem(read(detail) as ItemDetail) : loadView())
  } catch (error) {
    report(error)
    const open = read(detail)
    await (open ? loadItem(open) : loadView())
  }
}

export const openNew = (type: NewForm['type'], fields: Partial<NewForm> = {}) =>
  set(newItem, { type, subject: '', description: '', status: null, swimlane: null, mine: false, ...fields })

export const editNew = (fields: Partial<NewForm>) => update(newItem, (form) => form && { ...form, ...fields })

export const createItem = () =>
  action(async () => {
    const form = read(newItem)
    const current = read(project)
    if (!form?.subject.trim() || !current) return
    const made = await ask('item.create', {
      projectId: current.id,
      type: form.type,
      subject: form.subject,
      description: form.description,
      assignee: form.mine ? (read(session)?.userId ?? null) : null,
      status: form.status,
      sprint: read(view) === 'sprint' ? read(sprintId) : null,
      swimlane: form.swimlane,
      story: null
    })
    set(newItem, null)
    await loadView()
    set(notice, { tone: 'success', text: `Created #${made.ref}.` })
  })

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

/** An agent can finish while an item loads, so the answer may hold an older state than the one shown. */
function withNewestRun(item: ItemDetail): ItemDetail {
  const known = read(runs)[`${item.type}:${item.id}`]
  return known && known.updatedAt > (item.run?.updatedAt ?? 0) ? { ...item, run: known } : item
}

async function loadItem(item: { type: ItemType; id: number }): Promise<void> {
  const ticket = ++itemLoad
  try {
    const next = await ask('item.get', keyOf(item))
    if (ticket === itemLoad) set(detail, withNewestRun(next))
  } catch (error) {
    if (ticket === itemLoad) report(error, () => void loadItem(item))
  }
}

function show(item: { type: ItemType; id: number }): void {
  set(detail, null)
  set(start, null)
  set(edit, null)
  set(newTask, '')
  set(editedComment, null)
  set(doomedComment, null)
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
  set(edit, null)
  set(notice, null)
  // The list may show an old status or assignee.
  void loadView()
}

/** One request that answers with the item as it is afterwards. */
const rewrite = (request: (item: ItemDetail) => Promise<ItemDetail>, done?: () => void) => {
  const item = read(detail)
  if (!item) return
  return action(
    async () => {
      const next = await request(item)
      if (isOpen(item)) {
        set(detail, withNewestRun(next))
        done?.()
      }
    },
    // What the person typed stays in its form, so nothing is lost.
    (error) => (error.code === 'conflict' ? loadItem(item) : undefined)
  )
}

export const change = (fields: ItemChange, done?: () => void) =>
  rewrite((item) => ask('item.update', { ...keyOf(item), version: item.version, ...fields }), done)

const isOpen = (item: { type: ItemType; id: number }): boolean => {
  const top = read(trail).at(-1)
  return top?.id === item.id && top.type === item.type
}

export const addComment = () => (read(comment).trim() ? change({ comment: read(comment) }, () => set(comment, '')) : undefined)

export const saveComment = () => {
  const edited = read(editedComment)
  if (!edited?.text.trim()) return
  return rewrite((item) => ask('comment.edit', { ...keyOf(item), commentId: edited.id, text: edited.text }), () => set(editedComment, null))
}

export const deleteComment = (commentId: string) =>
  rewrite((item) => ask('comment.delete', { ...keyOf(item), commentId }), () => set(doomedComment, null))

let ticks: Promise<void> = Promise.resolve()
let waiting = 0

/** Shows the tick at once and saves in the background, one after the other, so several can be ticked quickly. */
export function check(line: number, raw: string, checked: boolean): Promise<void> {
  const item = read(detail)
  const description = item && toggle(item.description, line, raw, checked)
  if (!item || description === null) return Promise.resolve()
  set(detail, { ...item, description })
  waiting++
  ticks = ticks.then(async () => {
    try {
      const next = await ask('item.check', { ...keyOf(item), line, raw, checked })
      // While more ticks wait, this answer does not have them yet.
      if (waiting === 1 && isOpen(item)) set(detail, withNewestRun(next))
    } catch (error) {
      report(error)
      if (isOpen(item)) await loadItem(item)
    } finally {
      waiting--
    }
  })
  return ticks
}

export const openEdit = (item: ItemDetail) =>
  set(edit, { subject: item.subject, description: item.description, tags: item.tags.join(', '), blocked: item.blocked, blockedNote: item.blockedNote })

export const editFields = (fields: Partial<EditForm>) => update(edit, (form) => form && { ...form, ...fields })

export const saveEdit = () => {
  const form = read(edit)
  const item = read(detail)
  if (!form || !item) return
  const tags = form.tags.split(',').map((tag) => tag.trim()).filter(Boolean)
  const fields: ItemChange = {}
  // Only what changed is sent, so an untouched field can never be written back stale.
  if (form.subject !== item.subject) fields.subject = form.subject
  if (form.description !== item.description) fields.description = form.description
  if (tags.join() !== item.tags.join()) fields.tags = tags
  if (form.blocked !== item.blocked) fields.blocked = form.blocked
  if (form.blockedNote !== item.blockedNote) fields.blockedNote = form.blockedNote
  if (Object.keys(fields).length === 0) return set(edit, null)
  return change(fields, () => set(edit, null))
}

export const addTask = () =>
  action(async () => {
    const story = read(detail)
    const subject = read(newTask)
    if (!story || !subject.trim()) return
    await ask('item.create', { projectId: read(projectId) as number, type: 'task', subject, description: '', assignee: null, status: null, sprint: story.sprint, swimlane: null, story: story.id })
    set(newTask, '')
    if (isOpen(story)) await loadItem(story)
  })

export const deliver = (workspaceId: string, options: { allowDirty?: boolean; withoutPr?: boolean } = {}) =>
  action(async () => {
    await ask('work.deliver', { workspaceId, allowDirty: options.allowDirty ?? false, withoutPr: options.withoutPr ?? false })
  })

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
    const item = read(detail)
    const current = read(project)
    if (!item || !current) return
    const context = await ask('work.context', null)
    const statuses = current.statuses[item.type]
    const known = (id: string | undefined) => id === 'keep' || statuses.some((s) => String(s.id) === id)
    const guess = (pattern: RegExp) => String(statusLike(statuses, pattern)?.id ?? 'keep')
    const last = read(startChoices)[choicesKey(item)]
    const repository = repositoryFor(repositories.value, repositoryKeys(item), context.projects, current)
    set(start, {
      context,
      orcaProjectId: repository ?? '',
      remember: repositories.value[projectKey()] === undefined,
      baseBranch: '',
      agent: last?.agent ?? 'claude',
      instructions: DEFAULT_INSTRUCTIONS,
      moveTo: last && known(last.moveTo) ? last.moveTo : guess(/progress|doing|develop/i),
      postBranch: last?.postBranch ?? true,
      deliver: last?.deliver ?? true,
      draft: last?.draft ?? false,
      finishStatus: last && known(last.finishStatus) ? last.finishStatus : guess(/review|test|qa/i)
    })
  })

const projectKey = () => `${read(session)?.address}|${read(projectId)}`
const itemKey = (item: { type: ItemType; id: number }) => `${projectKey()}|${item.type}:${item.id}`
/** Most specific first: the item itself, the story or epic it belongs to, then its project. */
const repositoryKeys = (item: ItemDetail): string[] => [itemKey(item), ...(item.parent ? [itemKey(item.parent)] : []), projectKey()]

const choicesKey = (item: { type: ItemType }) => `${read(projectId)}:${item.type}`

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
        postBranch: form.postBranch,
        deliver: form.deliver,
        draft: form.draft,
        finishStatus: form.finishStatus === 'keep' ? null : Number(form.finishStatus)
      },
      120_000
    )
    const { agent, moveTo, postBranch, deliver, draft, finishStatus } = form
    update(repositories, (all) => ({ ...all, [itemKey(item)]: target.id, ...(form.remember && { [projectKey()]: target.id }) }))
    update(startChoices, (all) => ({ ...all, [choicesKey(item)]: { agent, moveTo, postBranch, deliver, draft, finishStatus } }))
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
