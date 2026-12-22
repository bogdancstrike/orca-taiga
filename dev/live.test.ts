// The real worker against the real Taiga from dev/taiga/up.sh. Runs only when asked:
//   TAIGA_LIVE=1 orca plugin test .
// It puts back the statuses it changes and deletes its comments.
import { assert, mockHost, mountWorker, test } from 'orca/testing'
import type { Answer, Api } from '../src/protocol'
import * as main from '../src/worker'

const live = process.env.TAIGA_LIVE === '1'
const address = `http://localhost:${process.env.TAIGA_PORT ?? 9000}`

test('live Taiga: every request the panel makes', async () => {
  if (!live) return
  const worker = await mountWorker(main, { host: mockHost({ results: { 'workspace.list': { workspaces: [], truncated: false } } }) })
  const ask = async <K extends keyof Api>(name: K, input: Api[K]['input']): Promise<Api[K]['output']> => {
    const answer = (await worker.request(name as string, input as never)) as unknown as Answer<Api[K]['output']>
    if (!answer.ok) throw Object.assign(new Error(answer.message), { code: answer.code })
    return answer.value
  }

  await assert.rejects(ask('session.login', { address, username: 'admin', password: 'wrong' }), /Wrong username/)
  await ask('session.login', { address, username: process.env.TAIGA_USER ?? 'admin', password: process.env.TAIGA_PASS ?? 'orca-dev-only' })

  const projects = await ask('projects.list', null)
  const id = (name: string) => projects.find((p) => p.name === name)!.id
  const demo = await ask('project.get', { projectId: id('DEMO') })
  assert.deepEqual([demo.views, demo.swimlanes.map((l) => l.name)], [['kanban'], ['iOS', 'Android']])
  assert.equal((await ask('view.list', { projectId: demo.id, view: 'kanban' })).items.length, 14)

  const acme = await ask('project.get', { projectId: id('ACME') })
  assert.deepEqual(acme.views, ['sprint', 'backlog', 'issues', 'epics'])
  const sprint = acme.sprints.find((s) => s.name === 'Sprint 2')!
  const content = await ask('view.sprint', { projectId: acme.id, sprintId: sprint.id })
  assert.deepEqual([content.stories.length, content.tasks.length, content.issues.length], [4, 9, 1])
  assert.equal((await ask('view.list', { projectId: acme.id, view: 'backlog' })).items.length, 3)
  const issues = (await ask('view.list', { projectId: acme.id, view: 'issues' })).items
  const epics = (await ask('view.list', { projectId: acme.id, view: 'epics' })).items
  assert.deepEqual([issues.length, epics.length], [3, 2])

  for (const item of [content.stories[0], content.tasks[0], issues[0], epics[0]]) {
    const key = { projectId: acme.id, type: item.type, id: item.id }
    const before = await ask('item.get', key)
    const other = acme.statuses[item.type].find((s) => s.id !== before.status)!
    const note = `Live test ${Date.now()}`
    const moved = await ask('item.update', { ...key, version: before.version, status: other.id, comment: note })
    assert.equal(moved.status, other.id)
    assert.equal(moved.comments[0].text, note)
    await assert.rejects(ask('item.update', { ...key, version: before.version, status: before.status }), /Someone else/)
    await ask('item.update', { ...key, version: moved.version, status: before.status, assignee: before.assignees[0] ?? null })
    const url = `https://github.com/acme/shop/pull/${item.ref}`
    assert.ok((await ask('item.link', { ...key, kind: 'pr', value: url })).links.some((l) => l.value === url))
    await ask('comment.edit', { ...key, commentId: moved.comments[0].id, text: `${note} edited` })
    const trimmed = await ask('comment.delete', { ...key, commentId: moved.comments[0].id })
    assert.ok(!trimmed.comments.some((c) => c.text.startsWith(note)))
  }
  const epic = await ask('item.get', { projectId: acme.id, type: 'epic', id: epics[0].id })
  assert.ok(epic.children.length > 0)
  const story = await ask('item.get', { projectId: acme.id, type: 'userstory', id: epic.children[0].id })
  assert.equal(story.parent?.type, 'epic')
  await worker.deactivate()
})
