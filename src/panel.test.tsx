import { afterEach, assert, mockHost, mount, test, type TestPanel } from 'orca/testing'
import { fakeWorker, kanban, story } from './fixtures'
import * as panel from './panel'

let view: TestPanel | undefined
afterEach(async () => {
  assert.deepEqual(view?.errors, [])
  assert.deepEqual(view?.warnings, [])
  assert.deepEqual(view?.refusals, [])
  await view?.unmount()
  view = undefined
})
const open = async (overrides = {}, plugin: Record<string, unknown> = {}) => {
  view = await mount(panel, { host: mockHost({ requests: fakeWorker(overrides) }), persisted: { plugin } })
  return view
}
const text = (v: TestPanel) => JSON.stringify(v.tree())

test('logs in, then forgets the password', async () => {
  let sent: unknown
  const v = await open({
    'session.get': () => ({ session: null, lastAddress: '' }),
    'session.login': (input: unknown) => {
      sent = input
      return { address: 'http://localhost:9000', userId: 5, username: 'admin', fullName: 'Ada Admin' }
    }
  })
  await v.type({ label: 'Taiga address' }, 'http://taiga.example.com')
  assert.match(text(v), /unencrypted/)
  await v.type({ label: 'Taiga address' }, 'localhost:9000', { replace: true })
  await v.type({ label: 'Username or email' }, 'admin')
  await v.type({ label: 'Password' }, 'secret')
  await v.press({ role: 'button', text: 'Log in' })
  assert.deepEqual(sent, { address: 'localhost:9000', username: 'admin', password: 'secret' })
  assert.ok(!/secret/.test(text(v)))
  assert.ok(v.find({ label: 'Project' }))
})

test('opens on the active sprint and switches project and view', async () => {
  const v = await open()
  assert.equal(v.valueOf({ type: 'Select', label: 'Sprint' }), '2')
  assert.match(text(v), /Checkout with saved cards/)
  assert.match(text(v), /Tasks without a story/)
  await v.select({ label: 'View' }, 'backlog')
  assert.match(text(v), /Wish lists/)
  await v.select({ label: 'Project' }, '2')
  assert.match(text(v), /Dark mode/)
  await v.select({ label: 'Swimlane' }, '1')
  assert.match(text(v), /2 \/ 1/)
})

test('filters issues by priority, and the filter does not leak into other views', async () => {
  const v = await open({}, { view: 'issues' })
  await v.select({ label: 'Priority' }, '2')
  assert.match(text(v), /Rounding bug/)
  assert.ok(!/Broken image/.test(text(v)))
  await v.select({ label: 'View' }, 'backlog')
  assert.equal(v.find({ text: 'Clear' }), null)
})

test('opens an item, changes its status and comments', async () => {
  const sent: Record<string, unknown>[] = []
  const v = await open({
    'item.update': (input: Record<string, unknown>) => {
      sent.push(input)
      return { ...story, version: 5 }
    }
  })
  await v.press({ role: 'button', text: /Checkout with saved cards/ })
  assert.match(text(v), /Acceptance criteria/)
  await v.select({ label: 'Status' }, '3')
  await v.type({ label: 'Add a comment' }, 'Done')
  await v.press({ role: 'button', text: 'Comment' })
  assert.deepEqual(sent, [
    { projectId: 1, type: 'userstory', id: 10, version: 4, status: 3 },
    { projectId: 1, type: 'userstory', id: 10, version: 5, comment: 'Done' }
  ])
  assert.equal(v.valueOf({ label: 'Add a comment' }), '')
})

test('starts work with Claude Code by default', async () => {
  let sent: Record<string, unknown> = {}
  const v = await open({
    'work.start': (input: Record<string, unknown>) => {
      sent = input
      return { workspaceId: 'w', branch: 'tg-10-checkout', warnings: [] }
    }
  })
  await v.press({ role: 'button', text: /Checkout with saved cards/ })
  await v.press({ role: 'button', text: 'Start work' })
  await v.select({ label: 'When it starts, move to' }, '2')
  await v.press({ role: 'button', text: 'Create workspace' })
  assert.deepEqual([sent.agent, sent.orcaProjectId, sent.hostId, sent.moveTo, sent.postBranch], ['claude', 'p1', 'local', 2, true])
  assert.match(text(v), /Workspace ready on tg-10-checkout/)
})

test('a full board stays inside Orca’s size limit', async () => {
  const many = Array.from({ length: 1000 }, (_, i) => ({ ...story, id: i + 1, ref: i + 1, status: (i % 3) + 1, tags: ['a', 'b', 'c'] }))
  const v = await open({ 'project.get': () => kanban, 'view.list': () => ({ items: many, truncated: true }) }, { projectId: 2 })
  assert.match(text(v), /first 1,000 items/)
  await v.press({ text: 'Show more (304)' })
  assert.ok(v.find({ text: 'Show more (274)' }))
})

test('an expired session returns to the login form with a reason', async () => {
  const host = mockHost({
    requests: {
      ...(fakeWorker() as object),
      'projects.list': () => ({ ok: false, code: 'signed_out', message: 'Your Taiga session ended. Log in again.' })
    } as never
  })
  view = await mount(panel, { host })
  assert.equal(view.valueOf({ label: 'Taiga address' }), 'http://localhost:9000')
  assert.match(text(view), /session ended/)
})
