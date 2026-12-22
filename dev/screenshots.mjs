// Retakes the pictures in docs/screenshots and assets/cover.png: `npm run screenshots`.
// Same page and worker as in Orca, in headless Chrome against the local Taiga. GitHub is a stand-in.
import { chmodSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { delimiter, join, resolve } from 'node:path'
import { chromium } from 'playwright-core'
import { startPreview } from './preview.mjs'

const root = resolve(import.meta.dirname, '..')
const bin = mkdtempSync(join(tmpdir(), 'orca-taiga-gh-'))
writeFileSync(join(bin, 'gh'), '#!/bin/sh\n[ "$2" = create ] && cat >/dev/null && echo https://github.com/acme/shop/pull/42 || echo "[]"\n')
chmodSync(join(bin, 'gh'), 0o755)
process.env.PATH = bin + delimiter + process.env.PATH

const api = `http://localhost:${process.env.TAIGA_PORT ?? 9000}/api/v1`
let token
const taiga = async (method, path, body) => {
  const res = await fetch(api + path, { method, headers: { 'content-type': 'application/json', ...(token && { authorization: `Bearer ${token}` }) }, body: body && JSON.stringify(body) })
  if (!res.ok) throw new Error(`${method} ${path}: ${res.status}`)
  const text = await res.text()
  return text ? JSON.parse(text) : null
}
token = (await taiga('POST', '/auth', { type: 'normal', username: 'admin', password: process.env.TAIGA_PASS ?? 'orca-dev-only' })).auth_token

const preview = await startPreview({ port: 0 })
const browser = await chromium.launch({ channel: 'chrome' })
const page = await browser.newPage({ viewport: { width: 1280, height: 800 }, deviceScaleFactor: 1.5 })
page.setDefaultTimeout(8000)
const shot = async (name) => {
  await page.waitForTimeout(250)
  await page.screenshot({ path: join(root, 'docs/screenshots', `${name}.png`) })
  console.log(name)
}
const card = (name) => page.locator('.card', { hasText: name })
const open = async (name) => {
  await page.locator('.title', { hasText: name }).first().click()
  await page.getByRole('heading', { name }).waitFor()
}
const back = () => page.getByTitle('Back (Esc)').click()

await page.goto(preview.url)
await page.getByLabel('Taiga address').fill(api.replace('/api/v1', ''))
await page.getByLabel('Username').fill('admin')
await page.getByLabel('Password').fill(process.env.TAIGA_PASS ?? 'orca-dev-only')
await page.getByRole('button', { name: 'Log in' }).click()
await page.getByLabel('Project').selectOption({ label: 'DEMO' })
await card('Dark mode').waitFor()

// A card on its way to the next column.
const from = await card('Biometric login').boundingBox()
const to = await card('Accessibility labels').boundingBox()
await page.mouse.move(from.x + 70, from.y + 12)
await page.mouse.down()
await page.mouse.move(to.x + 86, to.y + to.height + 8, { steps: 12 })
await shot('kanban')
await page.keyboard.press('Escape')
await page.mouse.up()

// A whole agent run on a real story, put back afterwards.
await open('Dark mode')
const id = (await taiga('GET', '/userstories?page_size=200')).find((s) => s.subject === 'Dark mode').id
const before = await taiga('GET', `/userstories/${id}`)
const known = new Set((await taiga('GET', `/history/userstory/${id}?type=comment`)).map((c) => c.id))
try {
  await page.getByRole('button', { name: 'Start work' }).click()
  await page.getByLabel('Repository', { exact: true }).last().selectOption({ label: 'acme-shop' })
  await page.getByRole('button', { name: 'Create workspace' }).click()
  await page.locator('.agent', { hasText: 'Agent working' }).waitFor()
  await preview.finishAgent(preview.workspaces[0], 'Follow the system’s dark mode\n\n- Colours switch with the phone, without a restart\n- A setting overrides it: Light, Dark or System\n- Tested on Android 13 and 15, with 6 new tests')
  await page.locator('.agent', { hasText: 'PR open' }).waitFor()
  await page.locator('.comment').first().waitFor()
  await page.getByTitle('Dismiss').click()
  await shot('agent')
} finally {
  const { version } = await taiga('GET', `/userstories/${id}`)
  await taiga('PATCH', `/userstories/${id}`, { version, status: before.status })
  for (const c of await taiga('GET', `/history/userstory/${id}?type=comment`)) {
    if (!known.has(c.id)) await taiga('POST', `/history/userstory/${id}/delete_comment?id=${c.id}`, {})
  }
}
await back()

await page.getByLabel('Project').selectOption({ label: 'ACME' })
await page.getByRole('tab', { name: 'Sprint' }).click()
await page.locator('.story').first().waitFor()
await shot('sprint')
await open('Checkout with saved cards')
await shot('story')
await page.getByRole('button', { name: 'Start work' }).click()
await page.locator('.start').waitFor()
await shot('start')
await page.setViewportSize({ width: 390, height: 800 })
await page.getByRole('button', { name: 'Cancel' }).click()
await shot('narrow')
await page.setViewportSize({ width: 1280, height: 800 })
await back()
await page.getByRole('tab', { name: 'Issues' }).click()
await page.locator('.row', { hasText: 'Session expires' }).waitFor()
await shot('issues')

const data = (file) => `data:image/png;base64,${readFileSync(join(root, file)).toString('base64')}`
await page.setContent(`<style>
  body{margin:0;width:1280px;height:800px;background:#0b2b33;color:#f2fbf9;font-family:Geist,Inter,system-ui,sans-serif;overflow:hidden;position:relative}
  header{display:flex;align-items:center;gap:26px;padding:56px 64px 0} header img{width:104px;border-radius:24px} header span{margin-left:auto;align-self:flex-start;padding:8px 16px;border:1px solid #4d8a84;border-radius:99px;font-size:18px;color:#d5f1ec}
  h1{font-size:54px;line-height:1;margin:0 0 12px;letter-spacing:-.02em} p{font-size:24px;margin:0;color:#a9d6ce}
  .shot{position:absolute;left:64px;top:216px;width:1216px;border-radius:14px 0 0 0;border:1px solid #2b5660;box-shadow:0 24px 60px #0008}
</style><header><img src="${data('assets/icon.png')}"><div><h1>Taiga for Orca</h1><p>Drag a card. Start an agent. Get the pull request.</p></div><span>Unofficial community plugin</span></header><img class="shot" src="${data('docs/screenshots/kanban.png')}">`)
await page.waitForTimeout(200)
await page.screenshot({ path: join(root, 'assets/cover.png') })
await browser.close()
preview.close()
process.exit(0)
