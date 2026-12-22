// The work list: project picker, views and filters.
import {
  Badge,
  Box,
  Button,
  Callout,
  Card,
  Collapsible,
  EmptyState,
  IconButton,
  Input,
  List,
  ListItem,
  Progress,
  Row,
  Select,
  Skeleton,
  Stack,
  Tab,
  Switch,
  Tabs,
  Text,
  Textarea,
  read,
  set,
  update,
  type IconName
} from 'orca'
import { NO_FILTERS, columns, groupByStatus, isFiltering, matcher, neighbours, sprintView, type Column, type Filters } from './board'
import type { Item, Project, RunState, Session, Status, ViewId } from './protocol'
import { RUN_LABEL } from './runs'
import type { NewForm } from './state'
import * as state from './state'

const PAGE = 30
const VIEWS: Record<ViewId, { label: string; icon: IconName }> = {
  kanban: { label: 'Kanban', icon: 'layers' },
  sprint: { label: 'Sprint', icon: 'rocket' },
  backlog: { label: 'Backlog', icon: 'package' },
  issues: { label: 'Issues', icon: 'bug' },
  epics: { label: 'Epics', icon: 'zap' }
}

export function ListView({ me }: { me: Session }) {
  const projects = read(state.projects)
  const project = read(state.project)
  if (projects?.length === 0) {
    return <EmptyState icon="folder" title="No projects yet" description="Your Taiga account is not a member of any project. Join or create one in Taiga, then refresh." />
  }
  return (
    <Stack gap="sm">
      <Select
        label="Project"
        labelHidden
        value={String(read(state.projectId) ?? '')}
        placeholder="Loading projects…"
        options={(projects ?? []).map((p) => ({ value: String(p.id), label: p.name }))}
        onChange={(id) => state.chooseProject(Number(id))}
      />
      {project ? <ProjectViews project={project} me={me} /> : <Loading />}
    </Stack>
  )
}

const Loading = () => <Skeleton shape="text" lines={8} label="Loading from Taiga" />

function ProjectViews({ project, me }: { project: Project; me: Session }) {
  const view = read(state.view)
  if (project.views.length === 0) {
    return <EmptyState icon="layers" title="No modules enabled" description="Turn on Kanban, Scrum, Issues or Epics for this project in Taiga." />
  }
  const filters = read(state.filters)
  // A priority chosen under Issues must not affect views that cannot show or clear it.
  const active = view === 'issues' ? filters : { ...filters, priority: 'any' }
  const keep = matcher(active, project, me.userId)
  return (
    <Stack gap="sm">
      <Tabs label="View" value={view} onChange={(v) => state.chooseView(v as ViewId)}>
        {project.views.map((v) => (
          <Tab key={v} value={v} label={VIEWS[v].label} />
        ))}
      </Tabs>
      <FilterBar project={project} view={view} filters={active} />
      <NewItem project={project} view={view} />
      <Content project={project} view={view} keep={keep} filtering={isFiltering(active)} />
    </Stack>
  )
}

function FilterBar({ project, view, filters }: { project: Project; view: ViewId; filters: Filters }) {
  const change = (fields: Partial<Filters>) => update(state.filters, (f) => ({ ...f, ...fields }))
  const types = view === 'issues' ? (['issue'] as const) : view === 'epics' ? (['epic'] as const) : view === 'sprint' ? (['userstory', 'task', 'issue'] as const) : (['userstory'] as const)
  const names = [...new Set(types.flatMap((t) => project.statuses[t].map((s) => s.name)))]
  // Keep a status chosen in another view visible, so an empty list explains itself.
  if (filters.status !== 'any' && !names.includes(filters.status)) names.push(filters.status)
  return (
    <Stack gap="xs">
      <Row gap="xs">
        <Box grow>
          <Input label="Search" labelHidden type="search" placeholder="Search or #ref" value={filters.text} onChange={(text) => change({ text })} />
        </Box>
        {isFiltering(filters) && (
          <Button size="sm" variant="ghost" onPress={() => set(state.filters, NO_FILTERS)}>
            Clear
          </Button>
        )}
      </Row>
      <Row gap="xs" wrap>
        <Select
          label="Assignee"
          labelHidden
          value={filters.assignee}
          options={[
            { value: 'any', label: 'Anyone' },
            { value: 'me', label: 'Assigned to me' },
            { value: 'none', label: 'Unassigned' },
            ...project.members.map((m) => ({ value: String(m.id), label: m.name }))
          ]}
          onChange={(assignee) => change({ assignee })}
        />
        <Select
          label="Status"
          labelHidden
          value={filters.status}
          options={[{ value: 'any', label: 'Any status' }, ...names.map((n) => ({ value: n, label: n }))]}
          onChange={(status) => change({ status })}
        />
        {view === 'issues' && (
          <Select
            label="Priority"
            labelHidden
            value={filters.priority}
            options={[{ value: 'any', label: 'Any priority' }, ...project.priorities.map((p) => ({ value: String(p.id), label: p.name }))]}
            onChange={(priority) => change({ priority })}
          />
        )}
      </Row>
    </Stack>
  )
}

const NEW: Record<ViewId, NewForm['type'][]> = { kanban: ['userstory'], sprint: ['userstory', 'issue'], backlog: ['userstory'], issues: ['issue'], epics: [] }
const NOUN = { userstory: 'story', task: 'task', issue: 'issue' }

function NewItem({ project, view }: { project: Project; view: ViewId }) {
  const form = read(state.newItem)
  const busy = read(state.busy)
  if (!form) {
    const types = NEW[view].filter((type) => project.canCreate[type] && (type !== 'issue' || project.views.includes('issues')))
    if (types.length === 0 || (view === 'sprint' && read(state.sprintId) === null)) return null
    return (
      <Row gap="xs">
        {types.map((type) => (
          <Button key={type} size="sm" variant="outline" icon="add" onPress={() => state.openNew(type)}>
            {`New ${NOUN[type]}`}
          </Button>
        ))}
      </Row>
    )
  }
  return (
    <Card title={`New ${NOUN[form.type]}`}>
      <Stack gap="sm">
        <Input label="Title" value={form.subject} maxLength={500} onChange={(subject) => state.editNew({ subject })} onSubmit={() => void state.createItem()} />
        <Textarea label="Description" rows={4} placeholder="Markdown. Lines like “- [ ] Works offline” become checkboxes." value={form.description} onChange={(description) => state.editNew({ description })} />
        <Row gap="sm" wrap>
          <Select
            label="Status"
            value={String(form.status ?? 'default')}
            options={[{ value: 'default', label: 'Default' }, ...project.statuses[form.type].map((s) => ({ value: String(s.id), label: s.name }))]}
            onChange={(v) => state.editNew({ status: v === 'default' ? null : Number(v) })}
          />
          {form.type === 'userstory' && project.swimlanes.length > 0 && (
            <Select
              label="Swimlane"
              value={String(form.swimlane ?? 'none')}
              options={[{ value: 'none', label: 'Default' }, ...project.swimlanes.map((s) => ({ value: String(s.id), label: s.name }))]}
              onChange={(v) => state.editNew({ swimlane: v === 'none' ? null : Number(v) })}
            />
          )}
        </Row>
        <Switch label="Assign to me" checked={form.mine} onChange={(mine) => state.editNew({ mine })} />
        <Row gap="xs">
          <Button disabled={busy || !form.subject.trim()} onPress={() => void state.createItem()}>
            Create
          </Button>
          <Button variant="ghost" disabled={busy} onPress={() => set(state.newItem, null)}>
            Cancel
          </Button>
        </Row>
      </Stack>
    </Card>
  )
}

type ContentProps = { project: Project; view: ViewId; keep: (item: Item) => boolean; filtering: boolean }

function Content({ project, view, keep, filtering }: ContentProps) {
  if (view === 'sprint') return <SprintBoard project={project} keep={keep} filtering={filtering} />
  const list = read(state.list)
  if (!list) return <Loading />
  return (
    <Stack gap="sm">
      {list.truncated && <Truncated />}
      {view === 'kanban' ? (
        <Kanban project={project} items={list.items} keep={keep} />
      ) : (
        <Plain project={project} view={view} items={list.items} keep={keep} filtering={filtering} />
      )}
    </Stack>
  )
}

const Truncated = () => <Callout tone="warning">Only the first 1,000 items are shown.</Callout>

const NoMatch = () => <EmptyState icon="filter" title="Nothing matches" description="Change or clear the filters above." />

function Kanban({ project, items, keep }: { project: Project; items: Item[]; keep: (item: Item) => boolean }) {
  const lane = read(state.lane)
  const board = read(state.layout) === 'board'
  const cols = columns(project, items, keep, lane)
  return (
    <Stack gap="sm">
      <Row gap="xs" justify="between">
        {project.swimlanes.length > 0 ? (
          <Select
            label="Swimlane"
            labelHidden
            value={lane === null ? 'all' : String(lane)}
            options={[{ value: 'all', label: 'All swimlanes' }, ...project.swimlanes.map((s) => ({ value: String(s.id), label: s.name }))]}
            onChange={(v) => set(state.lane, v === 'all' ? null : Number(v))}
          />
        ) : (
          <Text muted size="xs">{`${items.length} stories`}</Text>
        )}
        <Button size="sm" variant="ghost" icon={board ? 'expand' : 'layers'} tooltip={board ? 'Stack the columns' : 'Show the columns side by side'} onPress={() => set(state.layout, board ? 'list' : 'board')}>
          {board ? 'List' : 'Board'}
        </Button>
      </Row>
      {board ? (
        <Box direction="row" gap="sm" scroll="x" align="start">
          {cols.map((c) => (
            <Box key={c.status.id} width={230} shrink={false} padding="sm" gap="xs" radius="md" background="muted" border={c.over ? 'danger' : true}>
              <Row justify="between">
                <Text weight="semibold" size="sm" truncate>
                  {c.status.name}
                </Text>
                <Badge tone={c.over ? 'danger' : 'neutral'}>{count(c)}</Badge>
              </Row>
              <Cards id={`column-${c.status.id}`} label={c.status.name} items={c.items} project={project} inColumn arrows />
            </Box>
          ))}
        </Box>
      ) : (
        cols.map((c) => (
          <Collapsible key={c.status.id} title={`${c.status.name} (${count(c)})`} description={c.over ? 'Over the WIP limit' : undefined} defaultOpen={!c.status.closed}>
            <Cards id={`column-${c.status.id}`} label={c.status.name} items={c.items} project={project} inColumn arrows />
          </Collapsible>
        ))
      )}
    </Stack>
  )
}

/** `4 / 3` against a WIP limit, or `2 of 4` while a filter hides some. */
const count = ({ items, total, limit }: Column) =>
  (items.length < total ? `${items.length} of ${total}` : String(total)) + (limit === null ? '' : ` / ${limit}`)

function Plain({ project, view, items, keep, filtering }: ContentProps & { items: Item[] }) {
  const visible = items.filter(keep)
  if (visible.length === 0) {
    if (filtering) return <NoMatch />
    return <EmptyState icon={VIEWS[view].icon} title={view === 'backlog' ? 'The backlog is empty' : `No ${view} yet`} />
  }
  if (view !== 'issues') return <Cards id={view} label={VIEWS[view].label} items={visible} project={project} />
  return (
    <Stack gap="sm">
      {groupByStatus(project.statuses.issue, visible).map((g) => (
        <Collapsible key={g.status.id} title={`${g.status.name} (${g.items.length})`} defaultOpen={!g.status.closed}>
          <Cards id={`issues-${g.status.id}`} label={g.status.name} items={g.items} project={project} inColumn />
        </Collapsible>
      ))}
    </Stack>
  )
}

function SprintBoard({ project, keep, filtering }: { project: Project; keep: (item: Item) => boolean; filtering: boolean }) {
  const id = read(state.sprintId)
  const current = project.sprints.find((s) => s.id === id)
  if (!current) return <EmptyState icon="rocket" title="No sprints yet" description="Plan the first sprint in Taiga's backlog." />
  const content = read(state.sprint)
  const today = state.today()
  const note = (s: typeof current) => (s.closed ? ' (closed)' : s.start <= today && today <= s.finish ? ' (active)' : '')
  const board = content && sprintView(content, keep)
  return (
    <Stack gap="sm">
      <Select
        label="Sprint"
        labelHidden
        value={String(current.id)}
        options={project.sprints.map((s) => ({ value: String(s.id), label: s.name + note(s) }))}
        onChange={(v) => state.chooseSprint(Number(v))}
      />
      <Text muted size="xs">{`${day(current.start)} to ${day(current.finish)}`}</Text>
      {!content || !board ? (
        <Loading />
      ) : (
        <Stack gap="sm">
          {content.truncated && <Truncated />}
          {board.total > 0 && <Progress label={`${board.done} of ${board.total} done`} value={Math.round((board.done / board.total) * 100)} />}
          {board.rows.length + board.loose.length + board.issues.length === 0 &&
            (filtering ? <NoMatch /> : <EmptyState icon="rocket" title="This sprint is empty" />)}
          {board.rows.slice(0, limitOf('stories')).map(({ story, tasks }) => (
            <Box key={story.id} gap="xs" padding="xs" radius="md" border>
              <List label={`Story ${story.ref}`}>{card(story, project)}</List>
              <Actions item={story} project={project} />
              {tasks.length > 0 && (
                <Box paddingX="sm">
                  <Cards id={`story-${story.id}`} label={`Tasks of #${story.ref}`} items={tasks} project={project} />
                </Box>
              )}
            </Box>
          ))}
          <More id="stories" total={board.rows.length} />
          <Section id="loose" title="Tasks without a story" items={board.loose} project={project} />
          <Section id="sprint-issues" title="Issues" items={board.issues} project={project} />
        </Stack>
      )}
    </Stack>
  )
}

/** `2026-12-22` as a day in the person's own format; parsed as local so it never shifts by one. */
const day = (iso: string) => new Date(`${iso}T00:00:00`).toLocaleDateString(undefined, { day: 'numeric', month: 'short' })

function Section({ id, title, items, project }: { id: string; title: string; items: Item[]; project: Project }) {
  if (items.length === 0) return null
  return (
    <Stack gap="xs">
      <Text weight="semibold" size="sm">
        {title}
      </Text>
      <Cards id={id} label={title} items={items} project={project} />
    </Stack>
  )
}

const limitOf = (id: string) => read(state.shown)[id] ?? PAGE

function More({ id, total }: { id: string; total: number }) {
  const limit = limitOf(id)
  if (total <= limit) return null
  return (
    <Button size="sm" variant="ghost" onPress={() => update(state.shown, (s) => ({ ...s, [id]: limit + PAGE }))}>
      {`Show more (${total - limit})`}
    </Button>
  )
}

/** `inColumn`: the heading above already names the status. */
export function Cards({ id, label, items, project, inColumn, arrows }: { id: string; label: string; items: Item[]; project: Project; inColumn?: boolean; arrows?: boolean }) {
  if (items.length === 0) {
    return (
      <Text muted size="xs">
        No cards
      </Text>
    )
  }
  return (
    <Stack gap="xs">
      {items.slice(0, limitOf(id)).map((item) => (
        // A list row is one big button, so its actions sit beside it rather than inside.
        <Box key={`${item.type}-${item.id}`} radius="md" border={arrows} background={arrows ? 'card' : 'none'}>
          <List label={`${label} #${item.ref}`}>{card(item, project, inColumn)}</List>
          <Actions item={item} project={project} arrows={arrows} />
        </Box>
      ))}
      <More id={id} total={items.length} />
    </Stack>
  )
}

/** Move a card one column, or straight to done. */
function Actions({ item, project, arrows }: { item: Item; project: Project; arrows?: boolean }) {
  if (!project.canEdit[item.type] || item.type === 'epic') return null
  const { previous, next, done } = neighbours(project.statuses[item.type], item)
  const move = (status: Status) => () => void state.moveCard(item, { status: status.id })
  if (!arrows && !done) return null
  return (
    <Box direction="row" justify="end" paddingX="xs">
      {arrows && previous && (
        <Button size="xs" variant="ghost" tooltip={`Move #${item.ref} to ${previous.name}`} onPress={move(previous)}>
          ←
        </Button>
      )}
      {arrows && next && (
        <Button size="xs" variant="ghost" tooltip={`Move #${item.ref} to ${next.name}`} onPress={move(next)}>
          →
        </Button>
      )}
      {done && <IconButton icon="check" size="xs" variant="ghost" label={`Mark #${item.ref} ${done.name}`} onPress={move(done)} />}
    </Box>
  )
}

export const RUN_TONE: Record<RunState, 'accent' | 'success' | 'warning' | 'danger'> = {
  working: 'accent',
  waiting: 'warning',
  stopped: 'warning',
  delivering: 'accent',
  delivered: 'success',
  failed: 'danger'
}

const TYPE_ICON: Record<Item['type'], IconName> = { epic: 'zap', userstory: 'book', task: 'file-text', issue: 'bug' }

/** A function, not a component: a List accepts ListItem children only. */
export function card(item: Item, project: Project, inColumn = false) {
  const status = project.statuses[item.type].find((s) => s.id === item.status)
  const run = read(state.runs)[`${item.type}:${item.id}`]
  const priority = item.type === 'issue' ? project.priorities.find((p) => p.id === item.priority) : undefined
  return (
    <ListItem
      key={`${item.type}-${item.id}`}
      icon={TYPE_ICON[item.type]}
      title={`#${item.ref} ${item.subject}`}
      description={[item.assigneeName ?? 'Unassigned', ...item.tags].join(' · ')}
      onPress={() => state.openItem(item)}
    >
      <Row gap="xs" wrap>
        {status && !inColumn && <Badge tone={item.closed ? 'success' : 'neutral'}>{status.name}</Badge>}
        {run && <Badge tone={RUN_TONE[run.state]}>{run.state === 'delivered' && run.prUrl ? 'PR open' : RUN_LABEL[run.state]}</Badge>}
        {item.blocked && <Badge tone="danger">Blocked</Badge>}
        {priority && <Badge tone={/high|urgent|critical/i.test(priority.name) ? 'danger' : 'neutral'}>{priority.name}</Badge>}
      </Row>
    </ListItem>
  )
}

export function Header({ me }: { me: Session }) {
  return (
    <Row justify="between">
      <Text muted size="xs" truncate>
        {`${me.fullName} on ${me.address.replace(/^https?:\/\//, '')}`}
      </Text>
      <Row gap="none">
        <IconButton icon="refresh" label="Refresh" size="sm" variant="ghost" disabled={read(state.busy)} onPress={() => void state.refresh()} />
        <Button size="sm" variant="ghost" disabled={read(state.busy)} onPress={() => void state.logOut()}>
          Log out
        </Button>
      </Row>
    </Row>
  )
}
