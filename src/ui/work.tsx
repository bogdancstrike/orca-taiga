// The work list: project, views, filters, and what each view shows.
import { NO_FILTERS, groupByStatus, isFiltering, lanes, matcher, sprintView, type Filters } from '../board'
import type { Item, Project, Session, ViewId } from '../protocol'
import type { NewForm } from '../state'
import * as state from '../state'
import { Board, Row, Rows } from './cards'
import { Avatar, Button, Dot, Empty, Field, Icon, Loading, Pick, Toggle, day, type IconName } from './parts'
import { read, set, update } from './store'

export const VIEWS: Record<ViewId, { label: string; icon: IconName }> = {
  kanban: { label: 'Kanban', icon: 'board' },
  sprint: { label: 'Sprint', icon: 'rocket' },
  backlog: { label: 'Backlog', icon: 'rows' },
  issues: { label: 'Issues', icon: 'issue' },
  epics: { label: 'Epics', icon: 'epic' }
}

export function Work({ me }: { me: Session }) {
  const project = read(state.project)
  if (read(state.projects)?.length === 0) {
    return <Empty icon="folder" title="No projects yet">Your Taiga account is not a member of any project. Join or create one in Taiga, then refresh.</Empty>
  }
  if (!project) return <Loading label="Loading from Taiga" rows={8} />
  if (project.views.length === 0) {
    return <Empty icon="board" title="No modules enabled">Turn on Kanban, Scrum, Issues or Epics for this project in Taiga.</Empty>
  }
  const view = read(state.view)
  const filters = read(state.filters)
  // A priority chosen under Issues must not affect views that cannot show or clear it.
  const active = view === 'issues' ? filters : { ...filters, priority: 'any' }
  return (
    <>
      <nav class="tabs" role="tablist" aria-label="View">
        {project.views.map((v) => (
          <button key={v} type="button" role="tab" aria-selected={v === view} onClick={() => state.chooseView(v)}>
            <Icon name={VIEWS[v].icon} size={14} />{VIEWS[v].label}
          </button>
        ))}
      </nav>
      <FilterBar project={project} view={view} filters={active} me={me} />
      <NewItem project={project} />
      <Content project={project} view={view} keep={matcher(active, project, me.userId)} filtering={isFiltering(active)} />
    </>
  )
}

const NEW: Record<ViewId, NewForm['type'][]> = { kanban: ['userstory'], sprint: ['userstory', 'issue'], backlog: ['userstory'], issues: ['issue'], epics: [] }
const NOUN = { userstory: 'story', task: 'task', issue: 'issue' }

function FilterBar({ project, view, filters, me }: { project: Project; view: ViewId; filters: Filters; me: Session }) {
  const change = (fields: Partial<Filters>) => update(state.filters, (f) => ({ ...f, ...fields }))
  const types = view === 'issues' ? (['issue'] as const) : view === 'epics' ? (['epic'] as const) : view === 'sprint' ? (['userstory', 'task', 'issue'] as const) : (['userstory'] as const)
  const names = [...new Set(types.flatMap((t) => project.statuses[t].map((s) => s.name)))]
  // Keep a status chosen in another view visible, so an empty list explains itself.
  if (filters.status !== 'any' && !names.includes(filters.status)) names.push(filters.status)
  const creatable = NEW[view].filter((type) => project.canCreate[type] && (type !== 'issue' || project.views.includes('issues')) && (view !== 'sprint' || read(state.sprintId) !== null))
  return (
    <div class="filters">
      <label class="search">
        <Icon name="search" size={14} />
        <input type="search" aria-label="Search" placeholder="Search or #ref" value={filters.text} onInput={(e) => change({ text: e.currentTarget.value })} />
      </label>
      <Pick label="Assignee" value={filters.assignee} onPick={(assignee) => change({ assignee })} options={[
        { value: 'any', label: 'Anyone' },
        { value: 'me', label: 'Assigned to me' },
        { value: 'none', label: 'Unassigned' },
        ...project.members.filter((m) => m.id !== me.userId).map((m) => ({ value: String(m.id), label: m.name }))
      ]} />
      <Pick label="Status" value={filters.status} onPick={(status) => change({ status })} options={[{ value: 'any', label: 'Any status' }, ...names.map((n) => ({ value: n, label: n }))]} />
      {view === 'issues' && (
        <Pick label="Priority" value={filters.priority} onPick={(priority) => change({ priority })} options={[{ value: 'any', label: 'Any priority' }, ...project.priorities.map((p) => ({ value: String(p.id), label: p.name }))]} />
      )}
      {isFiltering(filters) && <Button kind="ghost" icon="close" onPress={() => set(state.filters, NO_FILTERS)}>Clear</Button>}
      <span class="spacer" />
      {view === 'kanban' && (
        <Button kind="ghost" icon={read(state.layout) === 'board' ? 'rows' : 'board'} title={read(state.layout) === 'board' ? 'Stack the columns' : 'Columns side by side'} onPress={() => update(state.layout, (l) => (l === 'board' ? 'list' : 'board'))} />
      )}
      {!read(state.newItem) && creatable.map((type) => <Button key={type} icon="plus" onPress={() => state.openNew(type)}>{`New ${NOUN[type]}`}</Button>)}
    </div>
  )
}

function NewItem({ project }: { project: Project }) {
  const form = read(state.newItem)
  if (!form) return null
  const busy = read(state.busy)
  return (
    <form class="panel" onSubmit={(e) => (e.preventDefault(), void state.createItem())}>
      <h3>{`New ${NOUN[form.type]}`}</h3>
      <Field label="Title"><input autofocus value={form.subject} maxLength={500} onInput={(e) => state.editNew({ subject: e.currentTarget.value })} /></Field>
      <Field label="Description"><textarea rows={4} placeholder="Markdown. A line like “- [ ] Works offline” becomes a checkbox." value={form.description} onInput={(e) => state.editNew({ description: e.currentTarget.value })} /></Field>
      <div class="line">
        <Field label="Status"><Pick label="Status" value={String(form.status ?? 'default')} onPick={(v) => state.editNew({ status: v === 'default' ? null : Number(v) })} options={[{ value: 'default', label: 'Default' }, ...project.statuses[form.type].map((s) => ({ value: String(s.id), label: s.name }))]} /></Field>
        {form.type === 'userstory' && project.swimlanes.length > 0 && (
          <Field label="Swimlane"><Pick label="Swimlane" value={String(form.swimlane ?? 'default')} onPick={(v) => state.editNew({ swimlane: v === 'default' ? null : Number(v) })} options={[{ value: 'default', label: 'Default' }, ...project.swimlanes.map((s) => ({ value: String(s.id), label: s.name }))]} /></Field>
        )}
      </div>
      <Toggle label="Assign to me" checked={form.mine} onChange={(mine) => state.editNew({ mine })} />
      <div class="line">
        <button class="button primary" type="submit" disabled={busy || !form.subject.trim()}>Create</button>
        <Button kind="ghost" disabled={busy} onPress={() => set(state.newItem, null)}>Cancel</Button>
      </div>
    </form>
  )
}

type ContentProps = { project: Project; view: ViewId; keep: (item: Item) => boolean; filtering: boolean }

function Content({ project, view, keep, filtering }: ContentProps) {
  if (view === 'sprint') return <SprintBoard project={project} keep={keep} filtering={filtering} />
  const list = read(state.list)
  if (!list) return <Loading label="Loading from Taiga" rows={8} />
  return (
    <>
      {list.truncated && <Truncated count={list.items.length} />}
      {view === 'kanban' ? (
        <Board project={project} lanes={lanes(project, list.items, keep)} stacked={read(state.layout) === 'list'} />
      ) : (
        <Plain project={project} view={view} items={list.items} keep={keep} filtering={filtering} />
      )}
    </>
  )
}

const Truncated = ({ count }: { count: number }) => <p class="note warn">Only the first {count.toLocaleString()} items are shown.</p>
const NoMatch = () => <Empty icon="search" title="Nothing matches">Change or clear the filters above.</Empty>

function Plain({ project, view, items, keep, filtering }: ContentProps & { items: Item[] }) {
  const visible = items.filter(keep)
  if (visible.length === 0) return filtering ? <NoMatch /> : <Empty icon={VIEWS[view].icon} title={view === 'backlog' ? 'The backlog is empty' : `No ${view} yet`} />
  if (view !== 'issues') return <Rows id={view} items={visible} project={project} />
  return (
    <>
      {groupByStatus(project.statuses.issue, visible).map((g) => (
        <details key={g.status.id} open={!g.status.closed}>
          <summary><Dot color={g.status.color} />{g.status.name}<span class="count">{g.items.length}</span></summary>
          <Rows id={`issues-${g.status.id}`} items={g.items} project={project} />
        </details>
      ))}
    </>
  )
}

function SprintBoard({ project, keep, filtering }: Omit<ContentProps, 'view'>) {
  const current = project.sprints.find((s) => s.id === read(state.sprintId))
  if (!current) return <Empty icon="rocket" title="No sprints yet">Plan the first sprint in Taiga’s backlog.</Empty>
  const content = read(state.sprint)
  const today = state.today()
  const note = (s: typeof current) => (s.closed ? ' (closed)' : s.start <= today && today <= s.finish ? ' (active)' : '')
  const board = content && sprintView(content, keep)
  const left = Math.round((Date.parse(current.finish) - Date.parse(today)) / 86_400_000)
  return (
    <>
      <div class="sprint">
        <Pick label="Sprint" value={String(current.id)} onPick={(v) => state.chooseSprint(Number(v))} options={project.sprints.map((s) => ({ value: String(s.id), label: s.name + note(s) }))} />
        <span class="quiet">{day(current.start)} to {day(current.finish)}{note(current) === ' (active)' && ` · ${left === 0 ? 'ends today' : `${left} ${left === 1 ? 'day' : 'days'} left`}`}</span>
        {board && board.total > 0 && (
          <span class="progress" title={`${board.done} of ${board.total} done`}>
            <progress max={board.total} value={board.done} aria-label="Sprint progress" />
            {board.done} of {board.total} done
          </span>
        )}
      </div>
      {!content || !board ? (
        <Loading label="Loading the sprint" rows={8} />
      ) : (
        <>
          {content.truncated && <Truncated count={content.stories.length + content.tasks.length + content.issues.length} />}
          {board.rows.length + board.loose.length + board.issues.length === 0 && (filtering ? <NoMatch /> : <Empty icon="rocket" title="This sprint is empty" />)}
          {board.rows.map(({ story, tasks }) => (
            <section key={story.id} class="story">
              <Row item={story} project={project} />
              {tasks.length > 0 && <div class="nested"><Rows id={`story-${story.id}`} items={tasks} project={project} /></div>}
            </section>
          ))}
          <Section id="loose" title="Tasks without a story" items={board.loose} project={project} />
          <Section id="sprint-issues" title="Issues" items={board.issues} project={project} />
        </>
      )}
    </>
  )
}

const Section = ({ id, title, items, project }: { id: string; title: string; items: Item[]; project: Project }) =>
  items.length === 0 ? null : (
    <section>
      <h3>{title}<span class="count">{items.length}</span></h3>
      <Rows id={id} items={items} project={project} />
    </section>
  )

export function TopBar({ me }: { me: Session }) {
  const projects = read(state.projects) ?? []
  const here = read(state.here)
  const color = read(state.project)?.members.find((m) => m.id === me.userId)?.color
  return (
    <header class="top">
      <Pick label="Project" value={String(read(state.projectId) ?? '')} onPick={(id) => state.chooseProject(Number(id))} options={projects.length > 0 ? projects.map((p) => ({ value: String(p.id), label: p.name })) : [{ value: '', label: 'Loading…' }]} />
      {here && <Button kind="ghost" icon="branch" title={`This workspace: #${here.ref} ${here.subject}`} onPress={state.openHere}>#{here.ref}</Button>}
      <span class="spacer" />
      <Button kind="ghost" icon="refresh" title="Refresh" disabled={read(state.busy)} onPress={state.refresh} />
      <details class="menu">
        <summary aria-label={`Account: ${me.fullName}`}><Avatar name={me.fullName} color={color} size={24} /></summary>
        <div>
          <strong>{me.fullName}</strong>
          <span class="quiet small">{me.address.replace(/^https?:\/\//, '')}</span>
          <Button icon="logout" disabled={read(state.busy)} onPress={state.logOut}>Log out</Button>
        </div>
      </details>
    </header>
  )
}
