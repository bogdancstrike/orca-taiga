// Sample data for tests and `orca plugin check`. Never loaded by Orca.
import type { Item, ItemDetail, ItemType, Project } from './protocol'

const status = (id: number, name: string, closed = false) => ({ id, name, closed, color: '#70728F', wipLimit: null })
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
  tasks: null,
  points: null,
  commentCount: 0,
  due: null,
  severity: null,
  kind: null,
  epics: [],
  ...fields
})

export const scrum: Project = {
  id: 1,
  name: 'ACME',
  slug: 'acme',
  views: ['sprint', 'backlog', 'issues', 'epics'],
  statuses: all([status(1, 'New'), status(2, 'In progress'), status(3, 'Done', true)]),
  priorities: [
    { id: 1, name: 'Low', color: '#A9AABC' },
    { id: 2, name: 'High', color: '#E44057' }
  ],
  severities: [],
  issueTypes: [],
  members: [
    { id: 5, name: 'Ada Admin', username: 'admin', color: '#cf9c28' },
    { id: 6, name: 'Bo Dev', username: 'bo', color: '#4c9c28' }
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
  owner: 'Bo Dev',
  ownerId: 6,
  createdAt: 1_700_000_000_000,
  modifiedAt: 1_700_000_100_000,
  watchers: [],
  attachments: [],
  blockedNote: '',
  children: [item(11, { type: 'task', subject: 'Tokenise cards', story: 10, storyRef: 10 })],
  parent: { type: 'epic', id: 20, ref: 20, subject: 'Payments' },
  comments: [{ id: 'c1', author: 'Bo Dev', authorId: 6, at: 1_700_000_000_000, text: 'Ready to start.' }],
  links: [{ kind: 'branch', value: 'tg-10-checkout' }],
  workspace: null,
  run: null
}
