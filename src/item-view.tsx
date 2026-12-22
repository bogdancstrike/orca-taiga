// One epic, story, task or issue: read it, change it, start work on it.
import {
  Badge,
  Box,
  Button,
  Callout,
  Card,
  Checkbox,
  Code,
  Heading,
  IconButton,
  Input,
  Link,
  Markdown,
  RelativeTime,
  Row,
  Select,
  Separator,
  Skeleton,
  Stack,
  Switch,
  Text,
  Textarea,
  read,
  set
} from 'orca'
import { neighbours } from './board'
import { addBoxes, segments, type Segment } from './checklist'
import { TYPE_LABEL, splitCriteria } from './launch'
import { Cards, RUN_TONE } from './list-view'
import type { Comment, ItemDetail, Project, Run } from './protocol'
import { RUN_LABEL } from './runs'
import * as state from './state'

/** Agents offered for a new workspace, by Orca's ids. Claude Code is the default. */
const AGENTS = [
  { value: 'claude', label: 'Claude Code' },
  { value: 'codex', label: 'Codex' },
  { value: 'gemini', label: 'Gemini CLI' },
  { value: 'opencode', label: 'OpenCode' },
  { value: 'none', label: 'No agent, only the workspace' }
]

export function ItemView() {
  const item = read(state.detail)
  const project = read(state.project)
  return (
    <Stack gap="sm">
      <Row justify="between">
        <Button size="sm" variant="ghost" onPress={state.back}>
          ← Back
        </Button>
        {item && <Link href={item.url}>Open in Taiga</Link>}
      </Row>
      {item && project ? <Loaded item={item} project={project} /> : <Skeleton shape="text" lines={10} label="Loading the item" />}
    </Stack>
  )
}

/** Orca refuses a longer text, and a refused text would blank the panel. */
const TEXT_MAX = 15_000

function Loaded({ item, project }: { item: ItemDetail; project: Project }) {
  const busy = read(state.busy)
  const canEdit = project.canEdit[item.type]
  const { done } = neighbours(project.statuses[item.type], item)
  return (
    <Stack gap="md">
      <Stack gap="xs">
        <Row gap="xs" wrap>
          <Badge tone="accent">{`${TYPE_LABEL[item.type]} #${item.ref}`}</Badge>
          {item.sprintName && <Badge>{item.sprintName}</Badge>}
          {item.closed && <Badge tone="success">Closed</Badge>}
          {item.tags.map((tag) => (
            <Badge key={tag}>{tag}</Badge>
          ))}
        </Row>
        <Heading level={2}>{item.subject}</Heading>
        {item.parent && <ParentLink parent={item.parent} />}
      </Stack>
      {item.blocked && (
        <Callout tone="danger" title="Blocked">
          {item.blockedNote || 'No reason given.'}
        </Callout>
      )}
      <Fields item={item} project={project} />
      {canEdit && !read(state.edit) && (
        <Row gap="xs" wrap>
          {done && (
            <Button size="sm" icon="check" variant="outline" disabled={busy} onPress={() => void state.change({ status: done.id })}>
              {`Mark ${done.name.toLowerCase()}`}
            </Button>
          )}
          <Button size="sm" icon="edit" variant="outline" disabled={busy || item.description.length > TEXT_MAX} tooltip={item.description.length > TEXT_MAX ? 'This description is too long to edit here. Use Open in Taiga.' : undefined} onPress={() => state.openEdit(item)}>
            Edit
          </Button>
        </Row>
      )}
      {item.run && <AgentRun run={item.run} />}
      <StartWork item={item} project={project} />
      {read(state.edit) ? <EditForm /> : <Description item={item} canEdit={canEdit} />}
      <Children item={item} project={project} />
      <Separator />
      <Links item={item} canComment={project.canComment[item.type]} />
      <Separator />
      <Comments item={item} project={project} />
    </Stack>
  )
}

function EditForm() {
  const form = read(state.edit)
  if (!form) return null
  const busy = read(state.busy)
  return (
    <Card title="Edit">
      <Stack gap="sm">
        <Input label="Title" value={form.subject} maxLength={500} invalid={!form.subject.trim()} onChange={(subject) => state.editFields({ subject })} />
        <Textarea label="Description" rows={14} value={form.description} maxLength={TEXT_MAX} onChange={(description) => state.editFields({ description })} />
        <Text muted size="xs">
          Markdown. A line like “- [ ] Works offline” becomes a checkbox.
        </Text>
        <Input label="Tags" placeholder="design, ios" value={form.tags} onChange={(tags) => state.editFields({ tags })} />
        <Switch label="Blocked" checked={form.blocked} onChange={(blocked) => state.editFields({ blocked })} />
        {form.blocked && <Input label="Why is it blocked?" value={form.blockedNote} onChange={(blockedNote) => state.editFields({ blockedNote })} />}
        <Row gap="xs">
          <Button disabled={busy || !form.subject.trim()} onPress={() => void state.saveEdit()}>
            {busy ? 'Saving…' : 'Save'}
          </Button>
          <Button variant="ghost" disabled={busy} onPress={() => set(state.edit, null)}>
            Cancel
          </Button>
        </Row>
      </Stack>
    </Card>
  )
}

function Description({ item, canEdit }: { item: ItemDetail; canEdit: boolean }) {
  const { range } = splitCriteria(item.description)
  if (!item.description.trim()) return <Text muted>No description.</Text>
  if (!range) return <Checklist parts={segments(item.description)} canEdit={canEdit} />
  const criteria = segments(item.description, range.from + 1, range.to)
  const boxes = criteria.filter((s) => s.kind === 'check')
  const boxed = canEdit && boxes.length === 0 ? addBoxes(item.description, range.from + 1, range.to) : item.description
  return (
    <Stack gap="md">
      <Card title="Acceptance criteria" description={boxes.length > 0 ? `${boxes.filter((s) => s.kind === 'check' && s.checked).length} of ${boxes.length} met` : undefined}>
        <Stack gap="sm">
          <Checklist parts={criteria} canEdit={canEdit} />
          {boxed !== item.description && (
            <Row>
              <Button size="sm" variant="ghost" icon="check" disabled={read(state.busy)} tooltip="Adds a checkbox to each point, in Taiga too" onPress={() => void state.change({ description: boxed })}>
                Make it a checklist
              </Button>
            </Row>
          )}
        </Stack>
      </Card>
      <Checklist parts={[...segments(item.description, 0, range.from), ...segments(item.description, range.to)]} canEdit={canEdit} />
    </Stack>
  )
}

function Checklist({ parts, canEdit }: { parts: Segment[]; canEdit: boolean }) {
  if (parts.length === 0) return null
  const locked = !canEdit || read(state.busy)
  return (
    <Stack gap="xs">
      {parts.map((part, i) =>
        part.kind === 'text' ? (
          <Markdown key={i} content={part.text.length > TEXT_MAX ? `${part.text.slice(0, TEXT_MAX)}\n\n*Shortened. Open it in Taiga for the rest.*` : part.text} />
        ) : (
          <Row key={i} gap="none">
            {part.depth > 0 && <Box width={part.depth * 20} shrink={false} />}
            <Checkbox label={part.label} checked={part.checked} disabled={locked} onChange={(checked) => void state.check(part.line, part.raw, checked)} />
          </Row>
        )
      )}
    </Stack>
  )
}

function Children({ item, project }: { item: ItemDetail; project: Project }) {
  const canAdd = item.type === 'userstory' && project.canCreate.task && project.views.includes('sprint')
  if (item.children.length === 0 && !canAdd) return null
  const label = item.type === 'epic' ? 'Stories' : 'Tasks'
  const done = item.children.filter((c) => c.closed).length
  const subject = read(state.newTask)
  return (
    <Stack gap="xs">
      <Heading level={3}>{item.children.length > 0 ? `${label} (${done} of ${item.children.length} done)` : label}</Heading>
      {item.children.length > 0 && <Cards id={`children-${item.id}`} label={label} items={item.children} project={project} />}
      {canAdd && (
        <Row gap="xs">
          <Box grow>
            <Input label="New task" labelHidden placeholder="Add a task" value={subject} maxLength={500} onChange={(v) => set(state.newTask, v)} onSubmit={() => void state.addTask()} />
          </Box>
          <Button size="sm" disabled={read(state.busy) || !subject.trim()} onPress={() => void state.addTask()}>
            Add
          </Button>
        </Row>
      )}
    </Stack>
  )
}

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
  const quiet = run.state === 'delivering'
  const uncommitted = run.state === 'failed' && /not committed/.test(run.message ?? '')
  return (
    <Card title="Agent">
      <Stack gap="xs">
        <Row gap="xs" wrap>
          <Badge tone={RUN_TONE[run.state]}>{RUN_LABEL[run.state]}</Badge>
          <Text size="xs" muted>
            {run.workspaceName} · <RelativeTime at={run.updatedAt} />
          </Text>
        </Row>
        <Text size="sm">{run.state === 'working' && !run.deliver ? 'It is working.' : RUN_TEXT[run.state]}</Text>
        {run.message && <Callout tone={run.state === 'failed' ? 'danger' : 'warning'}>{run.message}</Callout>}
        {run.prUrl && <Link href={run.prUrl}>{run.prUrl.replace(/^https?:\/\//, '')}</Link>}
        <Row gap="xs" wrap>
          <Button size="sm" icon="folder" disabled={busy} onPress={() => void state.openWorkspace(run.workspaceId)}>
            Open workspace
          </Button>
          {run.state !== 'delivered' && (
            <Button size="sm" variant="outline" icon="rocket" disabled={busy || quiet} tooltip="Push what is committed, open the pull request and report to Taiga" onPress={() => void state.deliver(run.workspaceId)}>
              {run.state === 'failed' ? 'Try again' : 'Deliver now'}
            </Button>
          )}
          {uncommitted && (
            <Button size="sm" variant="ghost" disabled={busy} onPress={() => void state.deliver(run.workspaceId, { allowDirty: true })}>
              Deliver without them
            </Button>
          )}
          {run.state === 'failed' && !uncommitted && (
            <Button size="sm" variant="ghost" disabled={busy} tooltip="Push the branch and report to Taiga, for repositories that are not on GitHub" onPress={() => void state.deliver(run.workspaceId, { withoutPr: true })}>
              Without a pull request
            </Button>
          )}
        </Row>
      </Stack>
    </Card>
  )
}

function ParentLink({ parent }: { parent: NonNullable<ItemDetail['parent']> }) {
  return (
    <Text size="sm" muted>
      {parent.type === 'epic' ? 'Epic ' : 'Story '}
      <Link onPress={() => state.openItem(parent)}>{`#${parent.ref} ${parent.subject}`}</Link>
    </Text>
  )
}

function Fields({ item, project }: { item: ItemDetail; project: Project }) {
  const locked = !project.canEdit[item.type] || read(state.busy)
  const statuses = project.statuses[item.type]
  const main = item.assignees[0]
  const known = main === undefined || project.members.some((m) => m.id === main)
  return (
    <Row gap="sm" wrap>
      <Select
        label="Status"
        value={String(item.status)}
        disabled={locked}
        options={statuses.map((s) => ({ value: String(s.id), label: s.name }))}
        onChange={(v) => void state.change({ status: Number(v) })}
      />
      <Select
        label="Assignee"
        value={main === undefined ? 'none' : String(main)}
        disabled={locked}
        options={[
          { value: 'none', label: 'Unassigned' },
          ...project.members.map((m) => ({ value: String(m.id), label: m.name })),
          // Someone who left the project is still shown as the assignee.
          ...(known ? [] : [{ value: String(main), label: item.assigneeName ?? `User ${main}` }])
        ]}
        onChange={(v) => void state.change({ assignee: v === 'none' ? null : Number(v) })}
      />
      {item.type === 'userstory' && project.swimlanes.length > 0 && (
        <Select
          label="Swimlane"
          value={String(item.swimlane ?? 'none')}
          disabled={locked}
          options={[...(item.swimlane === null ? [{ value: 'none', label: 'None' }] : []), ...project.swimlanes.map((s) => ({ value: String(s.id), label: s.name }))]}
          onChange={(v) => void state.change({ swimlane: v === 'none' ? null : Number(v) })}
        />
      )}
      {(item.type === 'userstory' || item.type === 'issue') && project.sprints.length > 0 && (
        <Select
          label="Sprint"
          value={String(item.sprint ?? 'none')}
          disabled={locked}
          options={[{ value: 'none', label: item.type === 'issue' ? 'None' : 'Backlog' }, ...project.sprints.map((s) => ({ value: String(s.id), label: s.name }))]}
          onChange={(v) => void state.change({ sprint: v === 'none' ? null : Number(v) })}
        />
      )}
      {item.type === 'issue' && item.priority !== null && (
        <Select
          label="Priority"
          value={String(item.priority)}
          disabled={locked}
          options={project.priorities.map((p) => ({ value: String(p.id), label: p.name }))}
          onChange={(v) => void state.change({ priority: Number(v) })}
        />
      )}
    </Row>
  )
}

function StartWork({ item, project }: { item: ItemDetail; project: Project }) {
  const form = read(state.start)
  const busy = read(state.busy)
  const { workspace } = item
  if (!form) {
    return (
      <Row gap="xs" wrap>
        {workspace && item.run?.workspaceId !== workspace.id && (
          <Button icon="folder" disabled={busy} onPress={() => void state.openWorkspace(workspace.id)}>
            {`Open ${workspace.name}`}
          </Button>
        )}
        <Button icon="branch" variant={workspace ? 'outline' : 'solid'} disabled={busy} onPress={() => void state.openStart()}>
          {workspace ? 'Start another' : 'Start work'}
        </Button>
      </Row>
    )
  }
  if (form.context.projects.length === 0) {
    return <Callout tone="warning" title="No Git project in Orca">Add a repository to Orca first, then start work from here.</Callout>
  }
  const local = form.context.projects.find((p) => p.id === form.orcaProjectId)?.hostId === 'local'
  return (
    <Card title="Start work" description="Creates a branch and a Git worktree in Orca, then starts the agent with this item.">
      <Stack gap="sm">
        <Select
          label="Repository"
          value={form.orcaProjectId}
          options={form.context.projects.map((p) => ({ value: p.id, label: p.hostId === 'local' ? p.name : `${p.name} (${p.hostId})` }))}
          onChange={(orcaProjectId) => state.editStart({ orcaProjectId })}
        />
        <Input label="Base branch" placeholder="The project's default" value={form.baseBranch} maxLength={255} onChange={(baseBranch) => state.editStart({ baseBranch })} />
        <Select label="Agent" value={form.agent} options={AGENTS} onChange={(agent) => state.editStart({ agent })} />
        {form.agent !== 'none' && (
          <Textarea label="Instructions" rows={3} maxLength={1500} value={form.instructions} onChange={(instructions) => state.editStart({ instructions })} />
        )}
        {project.canEdit[item.type] && (
          <Select
            label="When it starts, move to"
            value={form.moveTo}
            options={[{ value: 'keep', label: 'Keep the current status' }, ...project.statuses[item.type].map((s) => ({ value: String(s.id), label: s.name }))]}
            onChange={(moveTo) => state.editStart({ moveTo })}
          />
        )}
        {project.canComment[item.type] && (
          <Switch label="Post the branch to Taiga" checked={form.postBranch} onChange={(postBranch) => state.editStart({ postBranch })} />
        )}
        {form.agent !== 'none' && local && (
          <Switch label="When the agent finishes, open a pull request and report to Taiga" checked={form.deliver} onChange={(deliver) => state.editStart({ deliver })} />
        )}
        {form.agent !== 'none' && !local && (
          <Text muted size="xs">
            This repository is on another machine, so the pull request is up to you or the agent.
          </Text>
        )}
        {form.agent !== 'none' && local && form.deliver && (
          <Stack gap="sm">
            <Switch label="As a draft pull request" checked={form.draft} onChange={(draft) => state.editStart({ draft })} />
            {project.canEdit[item.type] && (
              <Select
                label="When it is delivered, move to"
                value={form.finishStatus}
                options={[{ value: 'keep', label: 'Keep the current status' }, ...project.statuses[item.type].map((s) => ({ value: String(s.id), label: s.name }))]}
                onChange={(finishStatus) => state.editStart({ finishStatus })}
              />
            )}
          </Stack>
        )}
        <Row gap="xs">
          <Button icon="play" disabled={busy || !form.orcaProjectId} onPress={() => void state.startWork()}>
            {busy ? 'Creating…' : 'Create workspace'}
          </Button>
          <Button variant="ghost" disabled={busy} onPress={() => set(state.start, null)}>
            Cancel
          </Button>
        </Row>
      </Stack>
    </Card>
  )
}

function Links({ item, canComment }: { item: ItemDetail; canComment: boolean }) {
  const busy = read(state.busy)
  const url = read(state.prUrl)
  return (
    <Stack gap="xs">
      <Heading level={3}>Branches and pull requests</Heading>
      {item.links.length === 0 && <Text muted size="sm">None linked yet.</Text>}
      {item.links.map((link) => (
        <Box key={`${link.kind}-${link.value}`} direction="row" gap="xs" align="center" wrap>
          <Badge tone={link.kind === 'pr' ? 'success' : 'neutral'}>{link.kind === 'pr' ? 'PR' : 'Branch'}</Badge>
          {link.kind === 'pr' ? <Link href={link.value}>{link.value.replace(/^https?:\/\//, '')}</Link> : <Code>{link.value}</Code>}
        </Box>
      ))}
      {canComment && (
        <Stack gap="xs">
          <Row gap="xs" wrap>
            <Button size="sm" variant="outline" icon="branch" disabled={busy} onPress={() => void state.linkCurrentBranch()}>
              Link current branch
            </Button>
            <Button size="sm" variant="outline" icon="search" disabled={busy} tooltip="Looks up the linked branch with the GitHub CLI" onPress={() => void state.findPr()}>
              Find PR
            </Button>
          </Row>
          <Row gap="xs">
            <Box grow>
              <Input label="Pull request address" labelHidden placeholder="https://github.com/…/pull/1" value={url} onChange={(v) => set(state.prUrl, v)} onSubmit={(v) => void state.link('pr', v)} />
            </Box>
            <Button size="sm" disabled={busy || !url.trim()} onPress={() => void state.link('pr', url)}>
              Link PR
            </Button>
          </Row>
        </Stack>
      )}
    </Stack>
  )
}

function Comments({ item, project }: { item: ItemDetail; project: Project }) {
  const canComment = project.canComment[item.type]
  const text = read(state.comment)
  return (
    <Stack gap="sm">
      <Heading level={3}>Comments</Heading>
      {canComment && (
        <Stack gap="xs">
          <Textarea label="Add a comment" labelHidden placeholder="Add a comment (Markdown)" rows={3} value={text} onChange={(v) => set(state.comment, v)} onSubmit={() => void state.addComment()} />
          <Row>
            <Button size="sm" disabled={read(state.busy) || !text.trim()} onPress={() => void state.addComment()}>
              Comment
            </Button>
          </Row>
        </Stack>
      )}
      {item.comments.length === 0 && <Text muted size="sm">No comments yet.</Text>}
      {item.comments.slice(0, 50).map((c) => (
        <OneComment key={c.id} comment={c} mine={project.isAdmin || c.authorId === read(state.session)?.userId} />
      ))}
    </Stack>
  )
}

function OneComment({ comment, mine }: { comment: Comment; mine: boolean }) {
  const busy = read(state.busy)
  const edited = read(state.editedComment)
  if (edited?.id === comment.id) {
    return (
      <Stack gap="xs">
        <Textarea label="Edit the comment" labelHidden rows={4} value={edited.text} onChange={(text) => set(state.editedComment, { id: comment.id, text })} />
        <Row gap="xs">
          <Button size="sm" disabled={busy || !edited.text.trim()} onPress={() => void state.saveComment()}>
            Save comment
          </Button>
          <Button size="sm" variant="ghost" disabled={busy} onPress={() => set(state.editedComment, null)}>
            Cancel
          </Button>
        </Row>
      </Stack>
    )
  }
  const doomed = read(state.doomedComment) === comment.id
  return (
    <Stack gap="none">
      <Row justify="between">
        <Text size="xs" muted>
          <Text weight="semibold">{comment.author}</Text> <RelativeTime at={comment.at} />
        </Text>
        {mine && !doomed && (
          <Row gap="none">
            <IconButton icon="edit" size="xs" variant="ghost" label="Edit comment" disabled={busy} onPress={() => set(state.editedComment, { id: comment.id, text: comment.text })} />
            <IconButton icon="delete" size="xs" variant="ghost" label="Delete comment" disabled={busy} onPress={() => set(state.doomedComment, comment.id)} />
          </Row>
        )}
      </Row>
      <Markdown content={comment.text.slice(0, TEXT_MAX)} />
      {doomed && (
        <Row gap="xs">
          <Button size="sm" tone="danger" disabled={busy} onPress={() => void state.deleteComment(comment.id)}>
            Delete this comment
          </Button>
          <Button size="sm" variant="ghost" disabled={busy} onPress={() => set(state.doomedComment, null)}>
            Keep it
          </Button>
        </Row>
      )}
    </Stack>
  )
}
