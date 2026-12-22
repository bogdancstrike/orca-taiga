// The panel <-> worker contract. Both sides read it, so it holds types and nothing else.

export type ItemType = 'epic' | 'userstory' | 'task' | 'issue'
export type ViewId = 'kanban' | 'sprint' | 'backlog' | 'issues' | 'epics'

export type Session = { address: string; userId: number; username: string; fullName: string }

export type ProjectRef = { id: number; name: string; slug: string }
export type Status = { id: number; name: string; closed: boolean; wipLimit: number | null }
export type Named = { id: number; name: string }
export type Member = { id: number; name: string; username: string }
export type Swimlane = { id: number; name: string; wipLimits: { status: number; limit: number }[] }
export type Sprint = { id: number; name: string; start: string; finish: string; closed: boolean }

export type Project = ProjectRef & {
  views: ViewId[]
  statuses: Record<ItemType, Status[]>
  priorities: Named[]
  members: Member[]
  swimlanes: Swimlane[]
  sprints: Sprint[]
  canEdit: Record<ItemType, boolean>
  canComment: Record<ItemType, boolean>
  canCreate: Record<ItemType, boolean>
  /** May edit and delete other people's comments too. */
  isAdmin: boolean
}

/** One card. Compact on purpose: a list of 1,000 has to fit in one worker answer. */
export type Item = {
  type: ItemType
  id: number
  ref: number
  subject: string
  status: number
  closed: boolean
  /** Everyone assigned; the main assignee is first. */
  assignees: number[]
  assigneeName: string | null
  tags: string[]
  blocked: boolean
  priority: number | null
  swimlane: number | null
  sprint: number | null
  /** The story a task belongs to. */
  story: number | null
  storyRef: number | null
}

export type ItemList = { items: Item[]; truncated: boolean }
export type SprintContent = { stories: Item[]; tasks: Item[]; issues: Item[]; truncated: boolean }

export type Comment = { id: string; author: string; authorId: number | null; at: number; text: string }
export type ItemLink = { kind: 'branch' | 'pr'; value: string }

export type RunState = 'working' | 'waiting' | 'stopped' | 'delivering' | 'delivered' | 'failed'
/** An agent the plugin started on an item. */
export type Run = {
  type: ItemType
  id: number
  workspaceId: string
  workspaceName: string
  state: RunState
  message: string | null
  prUrl: string | null
  agent: string
  /** Open a pull request and report to Taiga when it finishes. */
  deliver: boolean
  updatedAt: number
}

export type ItemDetail = Item & {
  version: number
  description: string
  url: string
  sprintName: string | null
  blockedNote: string
  /** Tasks of a story, or stories of an epic. */
  children: Item[]
  parent: { type: ItemType; id: number; ref: number; subject: string } | null
  comments: Comment[]
  links: ItemLink[]
  workspace: { id: string; name: string } | null
  run: Run | null
}

export type OrcaProject = { id: string; hostId: string; name: string }
export type WorkContext = {
  projects: OrcaProject[]
  /** The project of the focused workspace. */
  currentProjectId: string | null
  currentBranch: string | null
}

export type StartInput = {
  projectId: number
  type: ItemType
  id: number
  orcaProjectId: string
  hostId: string
  baseBranch: string
  /** An Orca agent id such as `claude`, or empty for a workspace without an agent. */
  agent: string
  instructions: string
  /** Move the item here once the workspace exists; null leaves it. */
  moveTo: number | null
  postBranch: boolean
  /** When the agent finishes: push, open a pull request and report to Taiga. */
  deliver: boolean
  draft: boolean
  /** Move the item here after that; null leaves it. */
  finishStatus: number | null
}
export type StartResult = { workspaceId: string; branch: string | null; warnings: string[] }

/** Orca only passes its own error codes to a panel, so expected failures travel as answers. */
export type Answer<T> = { ok: true; value: T } | { ok: false; code: string; message: string }

/** Only the fields to change. */
export type ItemChange = {
  status?: number
  assignee?: number | null
  comment?: string
  subject?: string
  description?: string
  tags?: string[]
  swimlane?: number | null
  sprint?: number | null
  priority?: number
  blocked?: boolean
  blockedNote?: string
}
export type NewItem = {
  projectId: number
  type: 'userstory' | 'task' | 'issue'
  subject: string
  description: string
  assignee: number | null
  status: number | null
  sprint: number | null
  swimlane: number | null
  /** The story a new task belongs to. */
  story: number | null
}

export type ItemKey = { projectId: number; type: ItemType; id: number }

/** Every request: what the panel sends and what a successful answer holds. */
export interface Api {
  'session.get': { input: null; output: { session: Session | null; lastAddress: string } }
  'session.login': { input: { address: string; username: string; password: string }; output: Session }
  'session.logout': { input: null; output: null }
  'projects.list': { input: null; output: ProjectRef[] }
  'project.get': { input: { projectId: number }; output: Project }
  'view.list': { input: { projectId: number; view: 'kanban' | 'backlog' | 'issues' | 'epics' }; output: ItemList }
  'view.sprint': { input: { projectId: number; sprintId: number }; output: SprintContent }
  'item.get': { input: ItemKey; output: ItemDetail }
  /** `version` guards against overwriting someone else's edit. */
  'item.update': { input: ItemKey & { version: number } & ItemChange; output: ItemDetail }
  /** A quick change from a list, where no version is known. */
  'item.move': { input: ItemKey & Pick<ItemChange, 'status' | 'swimlane' | 'sprint'>; output: Item }
  'item.create': { input: NewItem; output: Item }
  /** Ticks one checkbox of the description. `raw` is that line's text. */
  'item.check': { input: ItemKey & { line: number; raw: string; checked: boolean }; output: ItemDetail }
  'comment.edit': { input: ItemKey & { commentId: string; text: string }; output: ItemDetail }
  'comment.delete': { input: ItemKey & { commentId: string }; output: ItemDetail }
  'item.link': { input: ItemKey & ItemLink; output: ItemDetail }
  'item.findPr': { input: ItemKey; output: { url: string | null } }
  'work.context': { input: null; output: WorkContext }
  'work.start': { input: StartInput; output: StartResult }
  'work.runs': { input: { projectId: number }; output: Run[] }
  /** Pushes, opens the pull request and reports now. The outcome arrives as `work.changed`. */
  'work.deliver': { input: { workspaceId: string; allowDirty: boolean; withoutPr: boolean }; output: null }
  'work.open': { input: { workspaceId: string }; output: null }
}

/** What the worker tells open panels on its own. */
export interface Events {
  /** The workspace exists, but its agent did not start. */
  'work.agentFailed': { message: string }
  'work.changed': { run: Run }
}

type Wire = { [K in keyof Api]: { input: Api[K]['input']; output: Answer<Api[K]['output']> } }

declare module 'orca' {
  interface PluginRequests extends Wire {}
  interface PluginPanelEvents extends Events {}
}
declare module 'orca/host' {
  interface PluginRequests extends Wire {}
  interface PluginPanelEvents extends Events {}
}
