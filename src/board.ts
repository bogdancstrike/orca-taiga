// What each view shows, worked out from plain data. No I/O and no components.
import type { Item, OrcaProject, Project, Sprint, SprintContent, Status } from './protocol'

export type Filters = {
  text: string
  /** `any`, `none` (unassigned), `me`, or a user id as text. */
  assignee: string
  /** A status name rather than an id: stories, tasks and issues have separate statuses. */
  status: string
  priority: string
}
export const NO_FILTERS: Filters = { text: '', assignee: 'any', status: 'any', priority: 'any' }

export const isFiltering = (f: Filters): boolean =>
  f.text.trim() !== '' || f.assignee !== 'any' || f.status !== 'any' || f.priority !== 'any'

export function matcher(f: Filters, project: Project, me: number): (item: Item) => boolean {
  const text = f.text.trim().toLowerCase()
  const ref = /^#?(\d+)$/.exec(text)?.[1]
  const statusIds =
    f.status === 'any'
      ? null
      : new Set(Object.entries(project.statuses).flatMap(([type, list]) => list.filter((s) => s.name === f.status).map((s) => `${type}:${s.id}`)))
  return (item) => {
    if (f.assignee === 'none' && item.assignees.length > 0) return false
    if (f.assignee === 'me' && !item.assignees.includes(me)) return false
    if (/^\d+$/.test(f.assignee) && !item.assignees.includes(Number(f.assignee))) return false
    if (statusIds && !statusIds.has(`${item.type}:${item.status}`)) return false
    if (f.priority !== 'any' && item.priority !== null && String(item.priority) !== f.priority) return false
    if (!text) return true
    if (ref && String(item.ref) === ref) return true
    return item.subject.toLowerCase().includes(text) || item.tags.some((t) => t.toLowerCase().includes(text))
  }
}

export type Column = { status: Status; items: Item[]; total: number; limit: number | null; over: boolean }

/** Columns in board order. Counts and limits ignore the filters, so a limit never looks respected by hiding cards. */
export function columns(project: Project, items: Item[], keep: (item: Item) => boolean, lane: number | null): Column[] {
  const inLane = lane === null ? items : items.filter((i) => i.swimlane === lane)
  return project.statuses.userstory.map((status) => {
    const all = inLane.filter((i) => i.status === status.id)
    const limit = wipLimit(project, status, lane)
    return { status, items: all.filter(keep), total: all.length, limit, over: limit !== null && all.length > limit }
  })
}

function wipLimit(project: Project, status: Status, lane: number | null): number | null {
  if (project.swimlanes.length === 0) return status.wipLimit
  const lanes = lane === null ? project.swimlanes : project.swimlanes.filter((s) => s.id === lane)
  const limits = lanes.map((s) => s.wipLimits.find((w) => w.status === status.id)?.limit ?? null)
  // Without a limit on every lane there is no meaningful total.
  return limits.length === 0 || limits.includes(null) ? null : limits.reduce<number>((sum, n) => sum + (n ?? 0), 0)
}

/** The sprint running today, else the next open one, else the latest. */
export function defaultSprint(sprints: readonly Sprint[], today: string): Sprint | null {
  const oldestFirst = [...sprints].sort((a, b) => a.start.localeCompare(b.start))
  const open = oldestFirst.filter((s) => !s.closed)
  return (
    open.find((s) => s.start <= today && today <= s.finish) ??
    open.find((s) => s.start > today) ??
    open.at(-1) ??
    oldestFirst.at(-1) ??
    null
  )
}

export type SprintRow = { story: Item; tasks: Item[] }
export type SprintView = { rows: SprintRow[]; loose: Item[]; issues: Item[]; done: number; total: number }

/** A story stays when it or any of its tasks matches; its own match keeps all its tasks. */
export function sprintView(content: SprintContent, keep: (item: Item) => boolean): SprintView {
  const known = new Set(content.stories.map((s) => s.id))
  const rows = content.stories.flatMap((story) => {
    const tasks = content.tasks.filter((t) => t.story === story.id)
    if (keep(story)) return [{ story, tasks }]
    const hits = tasks.filter(keep)
    return hits.length > 0 ? [{ story, tasks: hits }] : []
  })
  const loose = content.tasks.filter((t) => t.story === null || !known.has(t.story))
  const work = [...content.stories, ...loose, ...content.issues]
  return {
    rows,
    loose: loose.filter(keep),
    issues: content.issues.filter(keep),
    done: work.filter((i) => i.closed).length,
    total: work.length
  }
}

export function groupByStatus(statuses: readonly Status[], items: readonly Item[]): { status: Status; items: Item[] }[] {
  return statuses.map((status) => ({ status, items: items.filter((i) => i.status === status.id) })).filter((g) => g.items.length > 0)
}

/** The columns left and right of a card, and the first status that counts as done. */
export function neighbours(statuses: readonly Status[], item: Item): { previous: Status | null; next: Status | null; done: Status | null } {
  const at = statuses.findIndex((s) => s.id === item.status)
  return {
    previous: at > 0 ? statuses[at - 1] : null,
    next: at >= 0 ? (statuses[at + 1] ?? null) : null,
    done: item.closed ? null : (statuses.find((s) => s.closed) ?? null)
  }
}

export type Move = { status?: number; swimlane?: number | null; sprint?: number | null }
export type Place = { before: number | null; after: number | null }

/** The board after a move, before Taiga has answered. Without a place the card goes last, as Taiga puts it. */
export function applyMove(items: Item[], moved: Item, statuses: readonly Status[], change: Move, place?: Place): Item[] {
  const closed = statuses.find((s) => s.id === change.status)?.closed ?? moved.closed
  const next = { ...moved, ...change, closed }
  const rest = items.filter((i) => i.id !== moved.id)
  const anchor = place?.before ?? place?.after ?? null
  const at = rest.findIndex((i) => i.id === anchor)
  if (at < 0) return [...rest, next]
  const index = place?.before != null ? at : at + 1
  return [...rest.slice(0, index), next, ...rest.slice(index)]
}

export type Lane = { id: number | null; name: string; columns: Column[] }

/** The board's rows. One without a name when the project has no swimlanes. */
export function lanes(project: Project, items: Item[], keep: (item: Item) => boolean): Lane[] {
  if (project.swimlanes.length === 0) return [{ id: null, name: '', columns: columns(project, items, keep, null) }]
  const rows: Lane[] = project.swimlanes.map((lane) => ({ id: lane.id, name: lane.name, columns: columns(project, items, keep, lane.id) }))
  const known = new Set(project.swimlanes.map((lane) => lane.id))
  const stray = items.filter((i) => i.swimlane === null || !known.has(i.swimlane))
  if (stray.length === 0) return rows
  const limitless = columns(project, stray, keep, null).map((column) => ({ ...column, limit: null, over: false }))
  return [{ id: null, name: 'No swimlane', columns: limitless }, ...rows]
}

/** A sensible first choice for a status, by the names teams use. */
export const statusLike = (statuses: readonly Status[], pattern: RegExp): Status | null => statuses.find((s) => !s.closed && pattern.test(s.name)) ?? null

/**
 * The repository to work in, or null when the person has to say: an earlier choice that Orca still
 * has, else the only repository there is, else the one named like the Taiga project.
 */
export function repositoryFor(chosen: Record<string, string>, keys: readonly string[], available: readonly OrcaProject[], project: { name: string; slug: string }): string | null {
  for (const key of keys) if (available.some((p) => p.id === chosen[key])) return chosen[key]
  if (available.length === 1) return available[0].id
  const alike = available.filter((p) => [project.name, project.slug].some((name) => name.toLowerCase() === p.name.toLowerCase()))
  return alike.length === 1 ? alike[0].id : null
}
