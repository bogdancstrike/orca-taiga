// One epic, story, task or issue: read it, change it, hand it to an agent.
import type { ComponentChildren } from 'preact'
import { neighbours } from '../board'
import { addBoxes, segments } from '../checklist'
import { TYPE_LABEL, splitCriteria } from '../launch'
import type { Comment, ItemDetail, Project, Run } from '../protocol'
import * as state from '../state'
import { Rows } from './cards'
import { Markdown } from './markdown'
import { Ago, Avatar, Button, Dot, Field, Icon, Loading, Pick, RunChip, TYPE_ICON, Toggle } from './parts'
import { read, set } from './store'
import { VIEWS } from './work'

/** Agents offered for a new workspace, by Orca's ids. Claude Code is the default. */
const AGENTS = [
  { value: 'claude', label: 'Claude Code' },
  { value: 'codex', label: 'Codex' },
  { value: 'gemini', label: 'Gemini CLI' },
  { value: 'opencode', label: 'OpenCode' },
  { value: 'none', label: 'No agent, only the workspace' }
]

/** Stays at the top while the page scrolls, so Back is always within reach. */
export function ItemBar() {
  const item = read(state.detail)
  const trail = read(state.trail)
  const open = trail.at(-1)
  const where = trail.length > 1 ? 'Back' : VIEWS[read(state.view)].label
  return (
    <header class="top item-bar">
      <button type="button" class="button back" title="Back (Esc)" onClick={state.back}><Icon name="back" /><span>{where}</span></button>
      {open && <span class="ref"><Icon name={TYPE_ICON[open.type]} size={14} />{TYPE_LABEL[open.type]}{item ? ` #${item.ref}` : ''}</span>}
      <span class="spacer" />
      <Button kind="ghost" icon="refresh" title="Refresh" disabled={read(state.busy)} onPress={state.refresh} />
      {item && <a class="button ghost square" href={item.url} target="_blank" rel="noreferrer" title="Open in Taiga" aria-label="Open in Taiga"><Icon name="external" /></a>}
    </header>
  )
}

export function ItemPage() {
  const item = read(state.detail)
  const project = read(state.project)
  if (!item || !project) return <Loading label="Loading the item" rows={10} />
  const editing = read(state.edit) !== null
  return (
    <div class="item">
      <div class="item-head">
        {item.parent && (
          <button type="button" class="link small" onClick={() => item.parent && state.openItem(item.parent)}>
            <Icon name={TYPE_ICON[item.parent.type]} size={13} />#{item.parent.ref} {item.parent.subject}
          </button>
        )}
        <h1>{item.subject}</h1>
        {item.blocked && <p class="note bad"><Icon name="alert" size={14} /><span><strong>Blocked.</strong> {item.blockedNote || 'No reason given.'}</span></p>}
        {!editing && <Actions item={item} project={project} />}
      </div>
      <aside><Properties item={item} project={project} /></aside>
      <div class="item-body">
        {read(state.start) && <StartForm item={item} project={project} />}
        {item.run && <AgentRun run={item.run} />}
        {editing ? <EditForm /> : <Description item={item} canEdit={project.canEdit[item.type]} />}
        <Children item={item} project={project} />
        <Attachments item={item} />
        <Links item={item} canComment={project.canComment[item.type]} />
        <Comments item={item} project={project} />
      </div>
    </div>
  )
}

function Actions({ item, project }: { item: ItemDetail; project: Project }) {
  const busy = read(state.busy)
  const { done } = neighbours(project.statuses[item.type], item)
  const { workspace } = item
  const canEdit = project.canEdit[item.type]
  return (
    <div class="line">
      {!read(state.start) && <Button icon="play" kind={item.run ? 'plain' : 'primary'} disabled={busy} onPress={state.openStart}>{workspace ? 'Start again' : 'Start work'}</Button>}
      {workspace && item.run?.workspaceId !== workspace.id && <Button icon="folder" disabled={busy} title={workspace.name} onPress={() => state.openWorkspace(workspace.id)}>Open workspace</Button>}
      {canEdit && done && <Button icon="check" disabled={busy} onPress={() => state.change({ status: done.id })}>{`Mark ${done.name.toLowerCase()}`}</Button>}
      {canEdit && <Button icon="edit" disabled={busy} onPress={() => state.openEdit(item)}>Edit</Button>}
    </div>
  )
}

const Property = ({ label, children }: { label: string; children: ComponentChildren }) => (
  <div class="property"><dt>{label}</dt><dd>{children}</dd></div>
)

function Properties({ item, project }: { item: ItemDetail; project: Project }) {
  const locked = !project.canEdit[item.type] || read(state.busy)
  const statuses = project.statuses[item.type]
  const main = item.assignees[0]
  const person = (id: number | null) => project.members.find((m) => m.id === id)
  const ids = (list: { id: number; name: string }[]) => list.map((o) => ({ value: String(o.id), label: o.name }))
  const color = (list: { id: number; color: string }[], id: number | null) => list.find((o) => o.id === id)?.color ?? 'transparent'
  const others = item.assignees.slice(1)
  return (
    <dl class="properties">
      <Property label="Status">
        <Pick label="Status" value={String(item.status)} disabled={locked} options={ids(statuses)} onPick={(v) => void state.change({ status: Number(v) })}><Dot color={color(statuses, item.status)} /></Pick>
      </Property>
      <Property label="Assignee">
        <Pick label="Assignee" value={main === undefined ? 'none' : String(main)} disabled={locked} onPick={(v) => void state.change({ assignee: v === 'none' ? null : Number(v) })} options={[
          { value: 'none', label: 'Unassigned' },
          ...ids(project.members),
          // Someone who left the project is still shown as the assignee.
          ...(main === undefined || person(main) ? [] : [{ value: String(main), label: item.assigneeName ?? `User ${main}` }])
        ]}><Avatar name={main === undefined ? null : (person(main)?.name ?? item.assigneeName ?? '?')} color={person(main ?? null)?.color} /></Pick>
      </Property>
      {others.length > 0 && <Property label="Also on it"><span class="avatars">{others.map((id) => <Avatar key={id} name={person(id)?.name ?? `User ${id}`} color={person(id)?.color} />)}</span></Property>}
      {item.type === 'userstory' && project.swimlanes.length > 0 && (
        <Property label="Swimlane">
          <Pick label="Swimlane" value={String(item.swimlane ?? 'none')} disabled={locked} onPick={(v) => void state.change({ swimlane: v === 'none' ? null : Number(v) })} options={[...(item.swimlane === null ? [{ value: 'none', label: 'None' }] : []), ...ids(project.swimlanes)]} />
        </Property>
      )}
      {(item.type === 'userstory' || item.type === 'issue') && project.sprints.length > 0 && (
        <Property label="Sprint">
          <Pick label="Sprint" value={String(item.sprint ?? 'none')} disabled={locked} onPick={(v) => void state.change({ sprint: v === 'none' ? null : Number(v) })} options={[{ value: 'none', label: item.type === 'issue' ? 'None' : 'Backlog' }, ...ids(project.sprints)]} />
        </Property>
      )}
      {item.type === 'task' && item.sprintName && <Property label="Sprint">{item.sprintName}</Property>}
      {item.type === 'issue' && (
        <>
          <Property label="Type"><Pick label="Type" value={String(item.kind)} disabled={locked} options={ids(project.issueTypes)} onPick={(v) => void state.change({ kind: Number(v) })}><Dot color={color(project.issueTypes, item.kind)} /></Pick></Property>
          <Property label="Priority"><Pick label="Priority" value={String(item.priority)} disabled={locked} options={ids(project.priorities)} onPick={(v) => void state.change({ priority: Number(v) })}><Dot color={color(project.priorities, item.priority)} /></Pick></Property>
          <Property label="Severity"><Pick label="Severity" value={String(item.severity)} disabled={locked} options={ids(project.severities)} onPick={(v) => void state.change({ severity: Number(v) })}><Dot color={color(project.severities, item.severity)} /></Pick></Property>
        </>
      )}
      {item.type !== 'epic' && (
        <Property label="Due">
          <input type="date" class={item.due ? '' : 'blank'} aria-label="Due date" value={item.due ?? ''} disabled={locked} onChange={(e) => void state.change({ due: e.currentTarget.value || null })} />
        </Property>
      )}
      {item.points !== null && <Property label="Points">{item.points}</Property>}
      <Property label="Tags"><Tags item={item} locked={locked} /></Property>
      <Property label="Created">{item.owner && <Avatar name={item.owner} color={person(item.ownerId)?.color} />}<span class="quiet"><Ago at={item.createdAt} /></span></Property>
      <Property label="Updated"><span class="quiet"><Ago at={item.modifiedAt} /></span></Property>
      {item.watchers.length > 0 && <Property label="Watching"><span class="avatars">{item.watchers.slice(0, 6).map((id) => <Avatar key={id} name={person(id)?.name ?? `User ${id}`} color={person(id)?.color} />)}</span></Property>}
    </dl>
  )
}

function Tags({ item, locked }: { item: ItemDetail; locked: boolean }) {
  return (
    <span class="tags">
      {item.tags.map((tag) => (
        <span key={tag} class="tag">{tag}{!locked && <button type="button" title={`Remove ${tag}`} aria-label={`Remove tag ${tag}`} onClick={() => void state.change({ tags: item.tags.filter((t) => t !== tag) })}><Icon name="close" size={11} /></button>}</span>
      ))}
      {!locked && (
        <input class="add-tag" aria-label="Add a tag" placeholder="+ tag" maxLength={60} onKeyDown={(e) => {
          const input = e.currentTarget
          if (e.key !== 'Enter' || !input.value.trim()) return
          void state.change({ tags: [...item.tags, input.value] })
          input.value = ''
        }} />
      )}
      {locked && item.tags.length === 0 && <span class="quiet">None</span>}
    </span>
  )
}

function EditForm() {
  const form = read(state.edit)
  if (!form) return null
  const busy = read(state.busy)
  return (
    <form class="panel" onSubmit={(e) => (e.preventDefault(), void state.saveEdit())}>
      <Field label="Title"><input value={form.subject} maxLength={500} onInput={(e) => state.editFields({ subject: e.currentTarget.value })} /></Field>
      <Field label="Description"><textarea rows={14} value={form.description} onInput={(e) => state.editFields({ description: e.currentTarget.value })} /></Field>
      <p class="quiet small">Markdown. A line like “- [ ] Works offline” becomes a checkbox.</p>
      <Toggle label="Blocked" checked={form.blocked} onChange={(blocked) => state.editFields({ blocked })} />
      {form.blocked && <Field label="Why is it blocked?"><input value={form.blockedNote} onInput={(e) => state.editFields({ blockedNote: e.currentTarget.value })} /></Field>}
      <div class="line">
        <button class="button primary" type="submit" disabled={busy || !form.subject.trim()}>{busy ? 'Saving…' : 'Save'}</button>
        <Button kind="ghost" disabled={busy} onPress={() => set(state.edit, null)}>Cancel</Button>
      </div>
    </form>
  )
}

function Description({ item, canEdit }: { item: ItemDetail; canEdit: boolean }) {
  const text = item.description
  const { range, rest } = splitCriteria(text)
  const onCheck = canEdit ? (line: number, raw: string, checked: boolean) => void state.check(line, raw, checked) : undefined
  if (!text.trim()) return canEdit ? <button type="button" class="placeholder" onClick={() => state.openEdit(item)}>Add a description…</button> : <p class="quiet">No description.</p>
  if (!range) return <Markdown text={text} onCheck={onCheck} />
  const boxes = segments(text, range.from + 1, range.to).flatMap((s) => (s.kind === 'check' ? [s] : []))
  const met = boxes.filter((b) => b.checked).length
  const boxed = canEdit && boxes.length === 0 ? addBoxes(text, range.from + 1, range.to) : text
  return (
    <>
      <section class="panel criteria">
        <h3>Acceptance criteria{boxes.length > 0 && <span class={`count ${met === boxes.length ? 'good' : ''}`}>{met} of {boxes.length}</span>}</h3>
        <Markdown text={text} from={range.from + 1} to={range.to} onCheck={onCheck} />
        {boxed !== text && <Button kind="ghost" icon="task" disabled={read(state.busy)} title="Adds a checkbox to each point, in Taiga too" onPress={() => state.change({ description: boxed })}>Make it a checklist</Button>}
      </section>
      {rest && <Markdown text={text} to={range.from} onCheck={onCheck} />}
      {rest && <Markdown text={text} from={range.to} onCheck={onCheck} />}
    </>
  )
}

function Children({ item, project }: { item: ItemDetail; project: Project }) {
  const canAdd = item.type === 'userstory' && project.canCreate.task && project.views.includes('sprint')
  if (item.children.length === 0 && !canAdd) return null
  const done = item.children.filter((c) => c.closed).length
  const subject = read(state.newTask)
  return (
    <section>
      <h3>{item.type === 'epic' ? 'Stories' : 'Tasks'}{item.children.length > 0 && <span class="count">{done} of {item.children.length}</span>}</h3>
      <Rows id={`children-${item.id}`} items={item.children} project={project} />
      {canAdd && (
        <form class="line" onSubmit={(e) => (e.preventDefault(), void state.addTask())}>
          <input class="grow" aria-label="New task" placeholder="Add a task" value={subject} maxLength={500} onInput={(e) => set(state.newTask, e.currentTarget.value)} />
          <button class="button plain" type="submit" disabled={read(state.busy) || !subject.trim()}>Add</button>
        </form>
      )}
    </section>
  )
}

const size = (bytes: number) => (bytes < 1024 * 1024 ? `${Math.max(1, Math.round(bytes / 1024))} KB` : `${(bytes / 1024 / 1024).toFixed(1)} MB`)

const Attachments = ({ item }: { item: ItemDetail }) =>
  item.attachments.length === 0 ? null : (
    <section>
      <h3>Attachments<span class="count">{item.attachments.length}</span></h3>
      {item.attachments.map((a) => <a key={a.url} class="file" href={a.url} target="_blank" rel="noreferrer"><Icon name="clip" size={14} /><span class="cut">{a.name}</span><span class="quiet small">{size(a.size)}</span></a>)}
    </section>
  )

const RUN_TEXT: Record<Run['state'], string> = {
  working: 'It is working. When it finishes, its branch is pushed, a pull request is opened and Taiga is updated.',
  waiting: 'It is waiting for your answer or approval in its workspace.',
  stopped: 'It is not working any more.',
  delivering: 'Pushing the branch, opening the pull request and updating Taiga…',
  delivered: 'The result is in Taiga.',
  failed: 'The work is safe in its workspace.'
}

function AgentRun({ run }: { run: Run }) {
  const busy = read(state.busy)
  const uncommitted = run.state === 'failed' && /not committed/.test(run.message ?? '')
  return (
    <section class={`panel agent ${run.state}`}>
      <h3>Agent<RunChip run={run} /><span class="quiet small"><Ago at={run.updatedAt} /></span></h3>
      <p>{run.state === 'working' && !run.deliver ? 'It is working.' : RUN_TEXT[run.state]}</p>
      {run.message && <p class={`note ${run.state === 'failed' ? 'bad' : 'warn'}`}>{run.message}</p>}
      {run.prUrl && <a href={run.prUrl} target="_blank" rel="noreferrer">{run.prUrl.replace(/^https?:\/\//, '')}</a>}
      <div class="line">
        <Button icon="folder" disabled={busy} title={run.workspaceName} onPress={() => state.openWorkspace(run.workspaceId)}>Open workspace</Button>
        {run.state !== 'delivered' && <Button icon="rocket" disabled={busy || run.state === 'delivering'} title="Push what is committed, open the pull request and report to Taiga" onPress={() => state.deliver(run.workspaceId)}>{run.state === 'failed' ? 'Try again' : 'Deliver now'}</Button>}
        {uncommitted && <Button kind="ghost" disabled={busy} onPress={() => state.deliver(run.workspaceId, { allowDirty: true })}>Deliver without them</Button>}
        {run.state === 'failed' && !uncommitted && <Button kind="ghost" disabled={busy} title="Push the branch and report to Taiga, for repositories that are not on GitHub" onPress={() => state.deliver(run.workspaceId, { withoutPr: true })}>Without a pull request</Button>}
      </div>
    </section>
  )
}

function StartForm({ item, project }: { item: ItemDetail; project: Project }) {
  const form = read(state.start)
  if (!form) return null
  const busy = read(state.busy)
  const close = <Button kind="ghost" disabled={busy} onPress={() => set(state.start, null)}>Cancel</Button>
  if (form.context.projects.length === 0) {
    return <section class="panel"><p class="note warn">Orca has no Git repository yet. Add one in Orca, then start work from here.</p><div class="line">{close}</div></section>
  }
  const local = form.context.projects.find((p) => p.id === form.orcaProjectId)?.hostId === 'local'
  const agent = form.agent !== 'none'
  const canEdit = project.canEdit[item.type]
  const statuses = [{ value: 'keep', label: 'Keep the current status' }, ...project.statuses[item.type].map((s) => ({ value: String(s.id), label: s.name }))]
  return (
    <form class="panel start" onSubmit={(e) => (e.preventDefault(), void state.startWork())}>
      <h3>Start work</h3>
      {!form.orcaProjectId && <p class="note warn">Which repository is this for? {project.name} has not been linked to one in Orca yet.</p>}
      <div class="pair">
        <Field label="Repository"><Pick label="Repository" value={form.orcaProjectId} onPick={(orcaProjectId) => state.editStart({ orcaProjectId })} options={[...(form.orcaProjectId ? [] : [{ value: '', label: 'Choose a repository…' }]), ...form.context.projects.map((p) => ({ value: p.id, label: p.hostId === 'local' ? p.name : `${p.name} (${p.hostId})` }))]} /></Field>
        <Field label="Base branch"><input placeholder="The project’s default" value={form.baseBranch} maxLength={255} onInput={(e) => state.editStart({ baseBranch: e.currentTarget.value })} /></Field>
        <Field label="Agent"><Pick label="Agent" value={form.agent} options={AGENTS} onPick={(v) => state.editStart({ agent: v })} /></Field>
        {canEdit && <Field label="When it starts, move to"><Pick label="When it starts, move to" value={form.moveTo} options={statuses} onPick={(moveTo) => state.editStart({ moveTo })} /></Field>}
      </div>
      {form.context.projects.length > 1 && <Toggle label={`Use this repository for everything in ${project.name}`} checked={form.remember} onChange={(remember) => state.editStart({ remember })} />}
      {agent && <Field label="Instructions"><textarea rows={3} maxLength={1500} value={form.instructions} onInput={(e) => state.editStart({ instructions: e.currentTarget.value })} /></Field>}
      {project.canComment[item.type] && <Toggle label="Post the branch to Taiga" checked={form.postBranch} onChange={(postBranch) => state.editStart({ postBranch })} />}
      {agent && local && <Toggle label="When the agent finishes, open a pull request and report to Taiga" checked={form.deliver} onChange={(deliver) => state.editStart({ deliver })} />}
      {agent && form.orcaProjectId && !local && <p class="quiet small">This repository is on another machine, so the pull request is up to you or the agent.</p>}
      {agent && local && form.deliver && (
        <div class="indent">
          <Toggle label="As a draft pull request" checked={form.draft} onChange={(draft) => state.editStart({ draft })} />
          {canEdit && <Field label="Then move to"><Pick label="Then move to" value={form.finishStatus} options={statuses} onPick={(finishStatus) => state.editStart({ finishStatus })} /></Field>}
        </div>
      )}
      <div class="line">
        <button class="button primary" type="submit" disabled={busy || !form.orcaProjectId}><Icon name="play" /><span>{busy ? 'Creating…' : 'Create workspace'}</span></button>
        {close}
      </div>
    </form>
  )
}

function Links({ item, canComment }: { item: ItemDetail; canComment: boolean }) {
  const busy = read(state.busy)
  const url = read(state.prUrl)
  if (item.links.length === 0 && !canComment) return null
  return (
    <section>
      <h3>Branches and pull requests</h3>
      {item.links.map((link) => (
        <div key={`${link.kind}-${link.value}`} class="file">
          <Icon name="branch" size={14} />
          {link.kind === 'pr' ? <a class="cut" href={link.value} target="_blank" rel="noreferrer">{link.value.replace(/^https?:\/\//, '')}</a> : <code class="cut">{link.value}</code>}
        </div>
      ))}
      {canComment && (
        <details class="quiet-details">
          <summary>Link one</summary>
          <form class="line" onSubmit={(e) => (e.preventDefault(), void state.link('pr', url))}>
            <input class="grow" aria-label="Pull request address" placeholder="https://github.com/…/pull/1" value={url} onInput={(e) => set(state.prUrl, e.currentTarget.value)} />
            <button class="button plain" type="submit" disabled={busy || !url.trim()}>Link PR</button>
          </form>
          <div class="line">
            <Button icon="search" disabled={busy} title="Looks up the linked branch with the GitHub CLI" onPress={state.findPr}>Find PR</Button>
            <Button icon="branch" disabled={busy} onPress={state.linkCurrentBranch}>Link current branch</Button>
          </div>
        </details>
      )}
    </section>
  )
}

function Comments({ item, project }: { item: ItemDetail; project: Project }) {
  const text = read(state.comment)
  const me = read(state.session)?.userId ?? null
  const color = (id: number | null) => project.members.find((m) => m.id === id)?.color
  return (
    <section class="comments">
      <h3>Comments{item.comments.length > 0 && <span class="count">{item.comments.length}</span>}</h3>
      {project.canComment[item.type] && (
        <form class="composer" onSubmit={(e) => (e.preventDefault(), void state.addComment())}>
          <Avatar name={read(state.session)?.fullName ?? null} color={color(me)} size={26} />
          <div class="grow">
            <textarea aria-label="Add a comment" placeholder="Add a comment (Markdown)" rows={text ? 4 : 1} value={text} onInput={(e) => set(state.comment, e.currentTarget.value)} onKeyDown={(e) => {
              if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) void state.addComment()
            }} />
            {text.trim() && <div class="line"><button class="button primary" type="submit" title="Ctrl or Cmd + Enter" disabled={read(state.busy)}>Comment</button></div>}
          </div>
        </form>
      )}
      {item.comments.slice(0, 100).map((c) => <OneComment key={c.id} comment={c} color={color(c.authorId)} mine={project.isAdmin || c.authorId === me} />)}
      {item.comments.length > 100 && <p class="quiet small">Older comments are in Taiga.</p>}
    </section>
  )
}

function OneComment({ comment, color, mine }: { comment: Comment; color: string | undefined; mine: boolean }) {
  const busy = read(state.busy)
  const edited = read(state.editedComment)
  const doomed = read(state.doomedComment) === comment.id
  return (
    <article class="comment">
      <Avatar name={comment.author} color={color} size={26} />
      <div class="grow">
        <div class="comment-head">
          <strong>{comment.author}</strong><span class="quiet small"><Ago at={comment.at} /></span>
          <span class="spacer" />
          {mine && edited?.id !== comment.id && !doomed && (
            <span class="hover">
              <Button kind="ghost" icon="edit" title="Edit comment" disabled={busy} onPress={() => set(state.editedComment, { id: comment.id, text: comment.text })} />
              <Button kind="ghost" icon="trash" title="Delete comment" disabled={busy} onPress={() => set(state.doomedComment, comment.id)} />
            </span>
          )}
        </div>
        {edited?.id === comment.id ? (
          <>
            <textarea aria-label="Edit the comment" rows={5} value={edited.text} onInput={(e) => set(state.editedComment, { id: comment.id, text: e.currentTarget.value })} />
            <div class="line">
              <Button kind="primary" disabled={busy || !edited.text.trim()} onPress={state.saveComment}>Save</Button>
              <Button kind="ghost" disabled={busy} onPress={() => set(state.editedComment, null)}>Cancel</Button>
            </div>
          </>
        ) : (
          <Markdown text={comment.text} />
        )}
        {doomed && (
          <div class="line">
            <Button kind="danger" disabled={busy} onPress={() => state.deleteComment(comment.id)}>Delete this comment</Button>
            <Button kind="ghost" disabled={busy} onPress={() => set(state.doomedComment, null)}>Keep it</Button>
          </div>
        )}
      </div>
    </article>
  )
}
