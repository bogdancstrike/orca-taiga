// Taiga's JSON -> the compact types the panel uses.
import type { Comment, Item, ItemType, Member, Named, Project, ProjectRef, Sprint, Status, Swimlane, ViewId } from '../protocol'
import type { Json } from './client'

/** REST collection, history name and web path of each type. */
export const ENDPOINT: Record<ItemType, { rest: string; history: string; web: string; permission: string }> = {
  epic: { rest: 'epics', history: 'epic', web: 'epic', permission: 'epic' },
  userstory: { rest: 'userstories', history: 'userstory', web: 'us', permission: 'us' },
  task: { rest: 'tasks', history: 'task', web: 'task', permission: 'task' },
  issue: { rest: 'issues', history: 'issue', web: 'issue', permission: 'issue' }
}

const byOrder = (a: Json, b: Json) => (a.order ?? 0) - (b.order ?? 0)
const named = (raw: Json): Named => ({ id: raw.id, name: raw.name })

export const mapProjectRef = (raw: Json): ProjectRef => ({ id: raw.id, name: raw.name, slug: raw.slug })

export const mapSprint = (raw: Json): Sprint => ({
  id: raw.id,
  name: raw.name,
  start: raw.estimated_start,
  finish: raw.estimated_finish,
  closed: Boolean(raw.closed)
})

const statuses = (raw: Json[] | undefined): Status[] =>
  [...(raw ?? [])]
    .filter((s) => !s.is_archived)
    .sort(byOrder)
    .map((s) => ({ id: s.id, name: s.name, closed: Boolean(s.is_closed), wipLimit: s.wip_limit ?? null }))

const mapSwimlane = (raw: Json): Swimlane => ({
  id: raw.id,
  name: raw.name,
  wipLimits: (raw.statuses ?? [])
    .filter((s: Json) => s.wip_limit != null)
    .map((s: Json) => ({ status: s.id, limit: s.wip_limit }))
})

export function mapProject(raw: Json, swimlanes: Json[], sprints: Json[]): Project {
  const permissions = new Set<string>(raw.my_permissions ?? [])
  const views: ViewId[] = []
  if (raw.is_kanban_activated) views.push('kanban')
  if (raw.is_backlog_activated) views.push('sprint', 'backlog')
  if (raw.is_issues_activated) views.push('issues')
  if (raw.is_epics_activated) views.push('epics')
  const can = (verb: string) =>
    Object.fromEntries(
      Object.entries(ENDPOINT).map(([type, e]) => [type, permissions.has(`${verb}_${e.permission}`)])
    ) as Record<ItemType, boolean>
  return {
    ...mapProjectRef(raw),
    views,
    statuses: {
      epic: statuses(raw.epic_statuses),
      userstory: statuses(raw.us_statuses),
      task: statuses(raw.task_statuses),
      issue: statuses(raw.issue_statuses)
    },
    priorities: [...(raw.priorities ?? [])].sort(byOrder).map(named),
    members: (raw.members ?? [])
      .filter((m: Json) => m.is_active !== false)
      .map((m: Json): Member => ({ id: m.id, name: m.full_name_display || m.username, username: m.username })),
    swimlanes: [...swimlanes].sort(byOrder).map(mapSwimlane),
    sprints: sprints.map(mapSprint).sort((a, b) => b.start.localeCompare(a.start)),
    canEdit: can('modify'),
    canComment: can('comment'),
    canCreate: can('add'),
    isAdmin: Boolean(raw.i_am_admin)
  }
}

export function mapItem(type: ItemType, raw: Json): Item {
  const main: number | null = raw.assigned_to ?? null
  const others: number[] = (raw.assigned_users ?? []).filter((id: number) => id !== main)
  return {
    type,
    id: raw.id,
    ref: raw.ref,
    subject: raw.subject ?? '',
    status: raw.status,
    closed: Boolean(raw.is_closed ?? raw.status_extra_info?.is_closed),
    assignees: main === null ? others : [main, ...others],
    assigneeName: raw.assigned_to_extra_info?.full_name_display ?? null,
    tags: (raw.tags ?? []).map((t: Json) => (Array.isArray(t) ? t[0] : t)),
    blocked: Boolean(raw.is_blocked),
    priority: raw.priority ?? null,
    swimlane: raw.swimlane ?? null,
    sprint: raw.milestone ?? null,
    story: raw.user_story ?? null,
    storyRef: raw.user_story_extra_info?.ref ?? null
  }
}

export const mapComments = (raw: Json[]): Comment[] =>
  raw
    .filter((c) => c.comment && !c.delete_comment_date)
    .map((c) => ({ id: String(c.id), author: c.user?.name || c.user?.username || 'Unknown', authorId: c.user?.pk ?? null, at: Date.parse(c.created_at), text: c.comment }))
    .sort((a, b) => b.at - a.at)
