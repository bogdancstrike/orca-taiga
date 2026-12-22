// Sample data for tests and `orca plugin check`. Never loaded by Orca.
import type { Api, Item, ItemDetail, ItemType, Project } from './protocol'

const status = (id: number, name: string, closed = false) => ({ id, name, closed, wipLimit: null })
const all = <T>(value: T) => ({ epic: value, userstory: value, task: value, issue: value })

export const item = (id: number, fields: Partial<Item> = {}): Item => ({
  type: 'userstory',
  id,
  ref: id,
  subject: `Item ${id}`,
  status: 1,
  closed: false,
  assignees: [],
  assigneeName: null,
  tags: [],
  blocked: false,
  priority: null,
  swimlane: null,
  sprint: null,
  story: null,
  storyRef: null,
  ...fields
})

export const scrum: Project = {
  id: 1,
  name: 'ACME',
  slug: 'acme',
  views: ['sprint', 'backlog', 'issues', 'epics'],
  statuses: all([status(1, 'New'), status(2, 'In progress'), status(3, 'Done', true)]),
  priorities: [
    { id: 1, name: 'Low' },
    { id: 2, name: 'High' }
  ],
  members: [
    { id: 5, name: 'Ada Admin', username: 'admin' },
    { id: 6, name: 'Bo Dev', username: 'bo' }
  ],
  swimlanes: [],
  sprints: [
    { id: 3, name: 'Sprint 3', start: '2999-02-01', finish: '2999-02-14', closed: false },
    { id: 2, name: 'Sprint 2', start: '2000-01-01', finish: '2998-01-01', closed: false },
    { id: 1, name: 'Sprint 1', start: '1999-01-01', finish: '1999-01-14', closed: true }
  ],
  canEdit: all(true),
  canComment: all(true),
  canCreate: all(true),
  isAdmin: false
}

export const kanban: Project = {
  ...scrum,
  id: 2,
  name: 'DEMO',
  slug: 'demo',
  views: ['kanban'],
  sprints: [],
  swimlanes: [
    { id: 1, name: 'iOS', wipLimits: [{ status: 2, limit: 1 }] },
    { id: 2, name: 'Android', wipLimits: [{ status: 2, limit: 2 }] }
  ]
}

export const boardItems = [
  item(1, { subject: 'Dark mode', status: 2, swimlane: 1, assignees: [5], assigneeName: 'Ada Admin', tags: ['design'] }),
  item(2, { subject: 'Biometric login', status: 2, swimlane: 1 }),
  item(3, { subject: 'Offline reading', status: 1, swimlane: 2, blocked: true }),
  item(4, { subject: 'Review prompt', status: 3, swimlane: 2, closed: true })
]

export const story: ItemDetail = {
  ...item(10, { subject: 'Checkout with saved cards', status: 2, assignees: [5], assigneeName: 'Ada Admin' }),
  version: 4,
  description: 'As a shopper I want to pay faster.\n\n## Acceptance criteria\n\n- Cards are tokenised\n- Works on mobile',
  url: 'http://localhost:9000/project/acme/us/10',
  sprint: 2,
  sprintName: 'Sprint 2',
  blockedNote: '',
  children: [item(11, { type: 'task', subject: 'Tokenise cards', story: 10, storyRef: 10 })],
  parent: { type: 'epic', id: 20, ref: 20, subject: 'Payments' },
  comments: [{ id: 'c1', author: 'Bo Dev', authorId: 6, at: 1_700_000_000_000, text: 'Ready to start.' }],
  links: [{ kind: 'branch', value: 'tg-10-checkout' }],
  workspace: null,
  run: null
}

const ok = <T>(value: T) => ({ ok: true as const, value })
type Fakes = { [K in keyof Api]?: (input: Api[K]['input']) => Api[K]['output'] }

/** Stands in for the worker. Pass overrides to change or record an answer. */
export function fakeWorker(overrides: Fakes = {}) {
  const fakes: Fakes = {
    'session.get': () => ({ session: { address: 'http://localhost:9000', userId: 5, username: 'admin', fullName: 'Ada Admin' }, lastAddress: 'http://localhost:9000' }),
    'session.logout': () => null,
    'projects.list': () => [scrum, kanban].map(({ id, name, slug }) => ({ id, name, slug })),
    'project.get': ({ projectId }) => (projectId === 1 ? scrum : kanban),
    'view.list': ({ view }) => ({
      truncated: false,
      items:
        view === 'issues'
          ? [item(30, { type: 'issue', subject: 'Rounding bug', priority: 2 }), item(31, { type: 'issue', subject: 'Broken image', priority: 1 })]
          : view === 'epics'
            ? [item(20, { type: 'epic', subject: 'Payments' })]
            : view === 'backlog'
              ? [item(12, { subject: 'Wish lists' })]
              : boardItems
    }),
    'view.sprint': () => ({
      stories: [item(10, { subject: story.subject, status: 2, assignees: [5], assigneeName: 'Ada Admin' })],
      tasks: [...story.children, item(13, { type: 'task', subject: 'Rotate certificates' })],
      issues: [],
      truncated: false
    }),
    'item.get': ({ type }: { type: ItemType }) => ({ ...story, type }),
    'work.runs': () => [],
    'work.context': () => ({ projects: [{ id: 'p1', hostId: 'local', name: 'shop' }], currentProjectId: 'p1', currentBranch: 'main' }),
    ...overrides
  }
  return Object.fromEntries(Object.entries(fakes).map(([name, run]) => [name, (input: never) => ok((run as (i: never) => unknown)(input))])) as never
}
