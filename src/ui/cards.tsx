// Cards, and the lists and boards made of them.
import { neighbours, type Lane } from '../board'
import type { Item, Project } from '../protocol'
import * as state from '../state'
import { startDrag } from './drag'
import { Assignees, Dot, Icon, Pick, RunChip, StatusChip, TYPE_ICON, day } from './parts'
import { read, update } from './store'

const PAGE = 30
const limitOf = (id: string) => read(state.shown)[id] ?? PAGE

function More({ id, total }: { id: string; total: number }) {
  const limit = limitOf(id)
  if (total <= limit) return null
  return (
    <button type="button" class="more-button" onClick={() => update(state.shown, (s) => ({ ...s, [id]: limit + PAGE }))}>
      Show {Math.min(PAGE, total - limit)} more of {total - limit}
    </button>
  )
}

/** The small facts under a title. Only what the item really has. */
function Facts({ item, project, showStatus }: { item: Item; project: Project; showStatus?: boolean }) {
  const run = read(state.runs)[`${item.type}:${item.id}`]
  const priority = item.type === 'issue' ? project.priorities.find((p) => p.id === item.priority) : undefined
  const kind = item.type === 'issue' ? project.issueTypes.find((t) => t.id === item.kind) : undefined
  const late = item.due !== null && !item.closed && item.due < state.today()
  return (
    <div class="facts">
      {showStatus && <StatusChip status={project.statuses[item.type].find((s) => s.id === item.status)} />}
      {run && <RunChip run={run} />}
      {item.blocked && <span class="chip bad"><Icon name="alert" size={12} />Blocked</span>}
      {kind && <span class="chip"><Dot color={kind.color} />{kind.name}</span>}
      {priority && <span class="chip" title="Priority"><Dot color={priority.color} />{priority.name}</span>}
      {item.epics.map((e) => <span key={e.ref} class="chip" title={`Epic #${e.ref} ${e.subject}`}><Dot color={e.color} /><span class="cut">{e.subject}</span></span>)}
      {item.tags.map((t) => <span key={t} class="tag">{t}</span>)}
      {item.tasks && <span class="fact" title={`${item.tasks.done} of ${item.tasks.total} tasks done`}><Icon name="task" size={13} />{item.tasks.done}/{item.tasks.total}</span>}
      {item.points !== null && <span class="fact" title="Points">{item.points} pt</span>}
      {item.commentCount > 0 && <span class="fact" title="Comments"><Icon name="comment" size={13} />{item.commentCount}</span>}
      {item.due && <span class={`fact ${late ? 'late' : ''}`} title={late ? 'Overdue' : 'Due'}><Icon name="calendar" size={13} />{day(item.due)}</span>}
    </div>
  )
}

function Done({ item, project }: { item: Item; project: Project }) {
  const { done } = neighbours(project.statuses[item.type], item)
  if (item.type === 'epic' || !project.canEdit[item.type]) return null
  if (!done) return item.closed ? <span class="tick on" title="Closed"><Icon name="check" size={13} /></span> : null
  return (
    <button type="button" class="tick" title={`Mark ${done.name}`} aria-label={`Mark #${item.ref} ${done.name}`} onClick={(e) => (e.stopPropagation(), void state.moveCard(item, { status: done.id }))}>
      <Icon name="check" size={13} />
    </button>
  )
}

/** Opens on a click anywhere except its own controls; the title is the button for the keyboard. */
const opens = (item: Item) => (e: MouseEvent) => {
  if (!(e.target as Element).closest('button, select, a')) state.openItem(item)
}

/** One line in a list. */
export function Row({ item, project, compact }: { item: Item; project: Project; compact?: boolean }) {
  const statuses = project.statuses[item.type]
  const status = statuses.find((s) => s.id === item.status)
  return (
    <div class={`row ${item.closed ? 'closed' : ''}`} onClick={opens(item)}>
      <Done item={item} project={project} />
      <div class="row-main">
        <button type="button" class="title" onClick={() => state.openItem(item)}>
          <span class="ref"><Icon name={TYPE_ICON[item.type]} size={13} />#{item.ref}</span>
          <span>{item.subject}</span>
        </button>
        <Facts item={item} project={project} />
      </div>
      {!compact && status && (
        <Pick label={`Status of #${item.ref}`} bare value={String(item.status)} disabled={!project.canEdit[item.type]} options={statuses.map((s) => ({ value: String(s.id), label: s.name }))} onPick={(v) => void state.moveCard(item, { status: Number(v) })}>
          <Dot color={status.color} />
        </Pick>
      )}
      <Assignees item={item} project={project} size={22} />
    </div>
  )
}

export function Rows({ id, items, project, compact }: { id: string; items: Item[]; project: Project; compact?: boolean }) {
  return (
    <div class="rows">
      {items.slice(0, limitOf(id)).map((item) => <Row key={`${item.type}-${item.id}`} item={item} project={project} compact={compact} />)}
      <More id={id} total={items.length} />
    </div>
  )
}

function Card({ item, project, onDrop, onKey }: { item: Item; project: Project; onDrop: (e: PointerEvent) => void; onKey: (e: KeyboardEvent) => void }) {
  const movable = project.canEdit.userstory
  return (
    <article class={`card ${item.blocked ? 'blocked' : ''} ${movable ? 'movable' : ''} ${item.closed ? 'closed' : ''}`} data-card={item.id} onClick={opens(item)} onPointerDown={movable ? onDrop : undefined} onKeyDown={movable ? onKey : undefined}>
      <div class="card-top">
        <span class="ref">#{item.ref}</span>
        <Done item={item} project={project} />
      </div>
      <button type="button" class="title" title={movable ? 'Alt + arrow keys move this card' : undefined} onClick={() => state.openItem(item)}>{item.subject}</button>
      <div class="card-foot">
        <Facts item={item} project={project} />
        <Assignees item={item} project={project} size={22} />
      </div>
    </article>
  )
}

const cellName = (lane: number | null, status: number) => `${lane ?? 'none'}:${status}`

/** Alt+Left/Right moves between columns and Alt+Up/Down between swimlanes, for people who do not drag. */
function keyMove(e: KeyboardEvent, item: Item, project: Project): void {
  if (!e.altKey) return
  const { previous, next } = neighbours(project.statuses.userstory, item)
  const lanes = project.swimlanes.map((l) => l.id)
  const at = item.swimlane === null ? -1 : lanes.indexOf(item.swimlane)
  const change =
    e.key === 'ArrowLeft' && previous ? { status: previous.id }
    : e.key === 'ArrowRight' && next ? { status: next.id }
    : e.key === 'ArrowUp' && at > 0 ? { swimlane: lanes[at - 1] }
    : e.key === 'ArrowDown' && at < lanes.length - 1 ? { swimlane: lanes[at + 1] }
    : null
  if (!change) return
  e.preventDefault()
  e.stopPropagation()
  void state.moveCard(item, change).then(() => document.querySelector<HTMLElement>(`[data-card="${item.id}"] .title`)?.focus())
}

/** Swimlanes down, statuses across. `stacked` puts the statuses below each other instead. */
export function Board({ project, lanes, stacked }: { project: Project; lanes: Lane[]; stacked: boolean }) {
  const drag = (item: Item) => (e: PointerEvent) =>
    startDrag(e, item.id, ({ cell, place }) => {
      const [lane, status] = cell.split(':')
      const swimlane = lane === 'none' ? null : Number(lane)
      if (swimlane === item.swimlane && Number(status) === item.status && place.before === null && place.after === null) return
      void state.moveCard(item, { status: Number(status), ...(project.swimlanes.length > 0 && { swimlane }) }, place)
    })
  const totals = project.statuses.userstory.map((s, i) => ({ status: s, total: lanes.reduce((n, l) => n + l.columns[i].total, 0) }))
  return (
    <div class={`board ${stacked ? 'stacked' : ''}`} data-board style={{ '--columns': totals.length }}>
      {!stacked && (
        <div class="board-head">
          {totals.map(({ status, total }) => (
            <div key={status.id} class="column-name"><Dot color={status.color} /><strong>{status.name}</strong><span class="count">{total}</span></div>
          ))}
        </div>
      )}
      {lanes.map((lane) => (
        <section key={lane.id ?? 'none'} class="lane" aria-label={lane.name || undefined}>
          {lane.name && <h3 class="lane-name">{lane.name}<span class="count">{lane.columns.reduce((n, c) => n + c.total, 0)}</span></h3>}
          <div class="cells">
            {lane.columns.map((column) => {
              const id = cellName(lane.id, column.status.id)
              const hidden = column.total - column.items.length
              return (
                <div key={id} class={`cell ${column.over ? 'over' : ''}`} data-cell={id} role="group" aria-label={`${column.status.name}${lane.name ? `, ${lane.name}` : ''}`}>
                  {stacked && <div class="column-name"><Dot color={column.status.color} /><strong>{column.status.name}</strong><span class="count">{column.total}</span></div>}
                  {column.limit !== null && (
                    <div class="limit" title={column.over ? 'Over the work-in-progress limit' : 'Work-in-progress limit'}>
                      {column.over && <Icon name="alert" size={12} />}
                      {column.total} of {column.limit}
                    </div>
                  )}
                  <div class="cards" data-cards>
                    {column.items.slice(0, limitOf(id)).map((item) => (
                      <Card key={item.id} item={item} project={project} onDrop={drag(item)} onKey={(e) => keyMove(e, item, project)} />
                    ))}
                  </div>
                  <More id={id} total={column.items.length} />
                  {hidden > 0 && <p class="quiet small">{hidden} hidden by the filters</p>}
                </div>
              )
            })}
          </div>
        </section>
      ))}
    </div>
  )
}
