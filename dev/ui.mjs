// The whole panel in headless Chrome against the local Taiga: `npm run test:ui`.
// It works on items it creates itself, and deletes them afterwards.
import assert from 'node:assert/strict'
import { after, before, test } from 'node:test'
import { chromium } from 'playwright-core'
import { startPreview } from './preview.mjs'

const api = `http://localhost:${process.env.TAIGA_PORT ?? 9000}/api/v1`
const mark = `UI ${Date.now()}`
let preview, browser, page, token
const errors = []
const made = []

async function taiga(method, path, body) {
  const res = await fetch(api + path, { method, headers: { 'content-type': 'application/json', ...(token && { authorization: `Bearer ${token}` }) }, body: body && JSON.stringify(body) })
  if (!res.ok) throw new Error(`${method} ${path}: ${res.status} ${await res.text()}`)
  const text = await res.text()
  return text ? JSON.parse(text) : null
}
const until = async (check, what) => {
  for (let i = 0; i < 100; i++) {
    if (await check()) return
    await new Promise((r) => setTimeout(r, 60))
  }
  assert.fail(`timed out: ${what}`)
}
const card = (name) => page.locator('.card', { hasText: name })
const cell = (status, lane) => page.getByRole('group', { name: `${status}, ${lane}`, exact: true })
const project = async (name) => (await taiga('GET', '/projects?member=' + (await taiga('GET', '/users/me')).id)).find((p) => p.name === name).id

before(async () => {
  token = (await taiga('POST', '/auth', { type: 'normal', username: 'admin', password: process.env.TAIGA_PASS ?? 'orca-dev-only' })).auth_token
  preview = await startPreview({ port: 0 })
  browser = await chromium.launch({ channel: 'chrome' })
  page = await browser.newPage({ viewport: { width: 1200, height: 1100 } })
  page.setDefaultTimeout(6000)
  page.on('pageerror', (e) => errors.push(e.message))
  await page.goto(preview.url)
})
after(async () => {
  for (const [kind, id] of made) await taiga('DELETE', `/${kind}/${id}`).catch(() => {})
  await browser?.close()
  preview?.close()
})

test('logs in and shows the board with people and limits', async () => {
  await page.getByLabel('Taiga address').fill(api.replace('/api/v1', ''))
  await page.getByLabel('Username').fill('admin')
  await page.getByLabel('Password').fill('orca-dev-only')
  await page.getByRole('button', { name: 'Log in' }).click()
  await page.getByLabel('Project').selectOption({ label: 'DEMO' })
  await card('Dark mode').waitFor()
  assert.equal(await card('Dark mode').getByRole('img', { name: 'Ada Admin' }).count(), 1)
  assert.match(await cell('In progress', 'iOS').innerText(), /of 1/)
})

let story
test('creates a story', async () => {
  await page.getByRole('button', { name: 'New story' }).click()
  await page.getByLabel('Title').fill(mark)
  await page.getByLabel('Description').fill('Intro **bold** <img src=x onerror=alert(1)>\n\n## Acceptance criteria\n\n- One\n- Two')
  await page.getByLabel('Swimlane').selectOption({ label: 'iOS' })
  await page.getByRole('button', { name: 'Create', exact: true }).click()
  await card(mark).waitFor()
  ;[story] = (await taiga('GET', `/userstories?project=${await project('DEMO')}`)).filter((s) => s.subject === mark)
  made.push(['userstories', story.id])
})

async function dragTo(name, target, at) {
  const from = await card(name).boundingBox()
  const to = await target.boundingBox()
  await page.mouse.move(from.x + 40, from.y + 12)
  await page.mouse.down()
  await page.mouse.move(from.x + 60, from.y + 30, { steps: 4 })
  await page.mouse.move(to.x + to.width / 2, to.y + at(to), { steps: 12 })
  await page.waitForTimeout(60)
}

test('dragging moves a card to another column and swimlane, at the place it was dropped', async () => {
  await dragTo(mark, card('Localise dates and numbers'), () => 6)
  assert.equal(await page.locator('.dropline').count(), 1)
  await page.mouse.up()
  const target = cell('Ready for test', 'Android')
  await target.locator('.card', { hasText: mark }).waitFor()
  assert.equal(await page.locator('.item').count(), 0, 'a drop must not open the card')
  let now
  await until(async () => (now = await taiga('GET', `/userstories/${story.id}`)).status !== story.status, 'the status in Taiga')
  assert.equal(now.status_extra_info.name, 'Ready for test')
  assert.notEqual(now.swimlane, story.swimlane)
  await page.getByRole('button', { name: 'Refresh' }).click()
  await page.waitForTimeout(500)
  const order = await target.locator('.card .title').allInnerTexts()
  assert.ok(order.indexOf(mark) < order.indexOf('Localise dates and numbers'), order.join())
})

test('Escape cancels a drag, and Alt+arrow moves without a mouse', async () => {
  await dragTo(mark, cell('New', 'iOS'), (b) => b.height - 8)
  await page.keyboard.press('Escape')
  await page.mouse.up()
  assert.equal(await cell('Ready for test', 'Android').locator('.card', { hasText: mark }).count(), 1)
  assert.equal(await page.locator('.drag-ghost, .dropline, .target').count(), 0)
  await card(mark).locator('.title').focus()
  await page.keyboard.press('Alt+ArrowLeft')
  await cell('In progress', 'Android').locator('.card', { hasText: mark }).waitFor()
  await until(async () => (await taiga('GET', `/userstories/${story.id}`)).status_extra_info.name === 'In progress', 'the keyboard move')
})

test('opens the story, ticks criteria, edits, tags and comments', async () => {
  await card(mark).locator('.title').click()
  await page.getByRole('heading', { name: mark }).waitFor()
  assert.equal(await page.locator('.md img').count(), 0)
  await page.getByRole('button', { name: 'Make it a checklist' }).click()
  await page.getByRole('checkbox', { name: 'Two' }).check()
  await until(async () => (await taiga('GET', `/userstories/${story.id}`)).description.includes('- [ ] One\n- [x] Two'), 'the tick in Taiga')
  await page.getByText('1 of 2').waitFor()

  await page.getByRole('button', { name: 'Edit', exact: true }).click()
  await page.getByLabel('Title').fill(`${mark} edited`)
  await page.getByRole('button', { name: 'Save' }).click()
  await page.getByRole('heading', { name: `${mark} edited` }).waitFor()
  await page.getByLabel('Add a tag').fill('Fresh')
  await page.getByLabel('Add a tag').press('Enter')
  await page.getByLabel('Remove tag fresh').waitFor()
  await page.getByLabel('Assignee').selectOption({ label: 'Bo Rivera' })
  await page.getByLabel('Due date').fill('2030-01-31')
  await until(async () => (await taiga('GET', `/userstories/${story.id}`)).due_date === '2030-01-31', 'the due date')

  await page.getByLabel('Add a comment').fill('Looks *good*')
  await page.getByLabel('Add a comment').press('Control+Enter')
  const comment = page.locator('.comment', { hasText: 'Looks good' })
  await comment.hover()
  await comment.getByRole('button', { name: 'Edit comment' }).click()
  await page.getByLabel('Edit the comment').fill('Looks great')
  await page.locator('.comment').getByRole('button', { name: 'Save' }).click()
  await page.locator('.comment', { hasText: 'Looks great' }).hover()
  await page.getByRole('button', { name: 'Delete comment' }).click()
  await page.getByRole('button', { name: 'Delete this comment' }).click()
  await page.locator('.comment').waitFor({ state: 'detached' })
  const now = await taiga('GET', `/userstories/${story.id}`)
  assert.deepEqual([now.tags.map((t) => t[0]), now.assigned_to_extra_info.username], [['fresh'], 'bo'])
})

test('an edit made meanwhile in Taiga is not overwritten, and the draft survives', async () => {
  await page.getByRole('button', { name: 'Edit', exact: true }).click()
  await page.getByLabel('Description').fill('my draft')
  const { version } = await taiga('GET', `/userstories/${story.id}`)
  await taiga('PATCH', `/userstories/${story.id}`, { version, description: 'theirs' })
  await page.getByRole('button', { name: 'Save' }).click()
  await page.getByRole('alert').filter({ hasText: 'Someone else' }).waitFor()
  assert.equal(await page.getByLabel('Description').inputValue(), 'my draft')
  assert.equal((await taiga('GET', `/userstories/${story.id}`)).description, 'theirs')
  await page.getByRole('button', { name: 'Cancel' }).click()
})

test('start work, the agent finishes, and the result is in Taiga', async () => {
  await page.getByRole('button', { name: 'Start work' }).click()
  // Two repositories and nothing chosen before: it asks instead of guessing.
  await page.getByText('Which repository is this for?').waitFor()
  assert.ok(await page.getByRole('button', { name: 'Create workspace' }).isDisabled())
  await page.getByLabel('Repository', { exact: true }).last().selectOption({ label: 'acme-shop' })
  await page.getByLabel('Agent', { exact: true }).selectOption({ label: 'Pi' })
  assert.equal(await page.getByLabel('Then move to').locator('option:checked').innerText(), 'Ready for test')
  await page.getByRole('button', { name: 'Create workspace' }).click()
  await page.locator('.agent', { hasText: 'Agent working' }).waitFor()
  const [workspace] = preview.workspaces
  assert.equal(workspace.projectId, 'shop')
  assert.equal(workspace.agent, 'pi')
  assert.match(workspace.prompt, /report\.md/)
  await preview.finishAgent(workspace, 'Do the thing\n\n- It works')
  // The remote is a folder, not GitHub, so opening a pull request fails and says so.
  await page.locator('.agent', { hasText: 'Delivery failed' }).waitFor()
  await page.getByRole('button', { name: 'Without a pull request' }).click()
  await page.locator('.agent', { hasText: 'Delivered' }).waitFor()
  await page.locator('.comment', { hasText: 'Do the thing' }).waitFor()
  const now = await taiga('GET', `/userstories/${story.id}`)
  assert.equal(now.status_extra_info.name, 'Ready for test')
})

test('Back is always in view, Escape works too, and the board stays where it was', async () => {
  await page.setViewportSize({ width: 360, height: 500 })
  await page.locator('.page').evaluate((p) => (p.scrollTop = 9999))
  assert.ok(await page.getByTitle('Back (Esc)').isVisible())
  await page.getByTitle('Back (Esc)').click()
  await card('Dark mode').waitFor()
  await page.locator('.page').evaluate((p) => (p.scrollTop = 250))
  await card('Dark mode').locator('.title').click()
  await page.getByRole('heading', { name: 'Dark mode' }).waitFor()
  // Another story of the same project now knows its repository.
  await page.getByRole('button', { name: /^Start/ }).click()
  assert.equal(await page.getByLabel('Repository', { exact: true }).last().locator('option:checked').innerText(), 'acme-shop')
  await page.getByRole('button', { name: 'Cancel' }).click()
  await page.keyboard.press('Escape')
  await card('Dark mode').waitFor()
  assert.ok((await page.locator('.page').evaluate((p) => p.scrollTop)) > 100)
  assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), 'no sideways page scroll')
  await page.setViewportSize({ width: 1200, height: 1100 })
})

test('every view of a Scrum project draws, and filters work', async () => {
  await page.getByLabel('Project').selectOption({ label: 'ACME' })
  for (const [tab, text] of [['Backlog', 'Wish'], ['Issues', 'Session expires'], ['Epics', 'Payments'], ['Sprint', 'Checkout with saved cards']]) {
    await page.getByRole('tab', { name: tab }).click()
    await page.locator('.row', { hasText: text }).first().waitFor()
  }
  await page.getByLabel('Search').fill('#9')
  await until(async () => (await page.locator('.story').count()) === 1, 'the search')
  await page.getByRole('button', { name: 'Clear' }).click()
  await page.getByLabel('Status').first().selectOption('New')
  assert.equal(await page.locator('.story', { hasText: 'Checkout with saved cards' }).locator('.nested .row').count(), 1)
  await page.getByRole('button', { name: 'Clear' }).click()
})

test('nothing failed quietly', () => assert.deepEqual(errors, []))
