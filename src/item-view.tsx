// One epic, story, task or issue: read it, change it, start work on it.
import {
  Badge,
  Box,
  Button,
  Callout,
  Card,
  Code,
  Heading,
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
import { TYPE_LABEL, splitCriteria } from './launch'
import { Cards } from './list-view'
import type { ItemDetail, Project } from './protocol'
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

function Loaded({ item, project }: { item: ItemDetail; project: Project }) {
  const { criteria, rest } = splitCriteria(item.description)
  return (
    <Stack gap="md">
      <Stack gap="xs">
        <Row gap="xs" wrap>
          <Badge tone="accent">{`${TYPE_LABEL[item.type]} #${item.ref}`}</Badge>
          {item.sprintName && <Badge>{item.sprintName}</Badge>}
          {item.blocked && <Badge tone="danger">Blocked</Badge>}
          {item.tags.map((tag) => (
            <Badge key={tag}>{tag}</Badge>
          ))}
        </Row>
        <Heading level={2}>{item.subject}</Heading>
        {item.parent && <ParentLink parent={item.parent} />}
      </Stack>
      <Fields item={item} project={project} />
      <StartWork item={item} project={project} />
      {criteria && (
        <Card title="Acceptance criteria">
          <Markdown content={criteria} />
        </Card>
      )}
      {rest ? <Markdown content={rest} /> : !criteria && <Text muted>No description.</Text>}
      {item.children.length > 0 && (
        <Stack gap="xs">
          <Heading level={3}>{item.type === 'epic' ? 'Stories' : 'Tasks'}</Heading>
          <Cards id={`children-${item.id}`} label={item.type === 'epic' ? 'Stories' : 'Tasks'} items={item.children} project={project} />
        </Stack>
      )}
      <Separator />
      <Links item={item} canComment={project.canComment[item.type]} />
      <Separator />
      <Comments item={item} canComment={project.canComment[item.type]} />
    </Stack>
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
        onChange={(v) => void state.setStatus(Number(v))}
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
        onChange={(v) => void state.setAssignee(v === 'none' ? null : Number(v))}
      />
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
        {workspace && (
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
            label="Then move to"
            value={form.moveTo}
            options={[{ value: 'keep', label: 'Keep the current status' }, ...project.statuses[item.type].map((s) => ({ value: String(s.id), label: s.name }))]}
            onChange={(moveTo) => state.editStart({ moveTo })}
          />
        )}
        {project.canComment[item.type] && (
          <Switch label="Post the branch to Taiga" checked={form.postBranch} onChange={(postBranch) => state.editStart({ postBranch })} />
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

function Comments({ item, canComment }: { item: ItemDetail; canComment: boolean }) {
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
        <Stack key={c.id} gap="none">
          <Text size="xs" muted>
            <Text weight="semibold">{c.author}</Text> <RelativeTime at={c.at} />
          </Text>
          <Markdown content={c.text} />
        </Stack>
      ))}
    </Stack>
  )
}
