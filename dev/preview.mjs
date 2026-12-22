// The panel in a plain browser: the real page and the real worker, with a stand-in for Orca.
//   node dev/preview.mjs            then open http://localhost:4900
// Needs the Taiga from dev/taiga/up.sh. Orca itself never uses this file.
import { execFileSync } from 'node:child_process'
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs'
import { createServer } from 'node:http'
import { tmpdir } from 'node:os'
import { extname, join, resolve } from 'node:path'
import { pathToFileURL } from 'node:url'
import { build } from 'esbuild'

const root = resolve(import.meta.dirname, '..')
const git = (cwd, ...args) => execFileSync('git', ['-c', 'user.name=Demo', '-c', 'user.email=demo@example.com', ...args], { cwd, encoding: 'utf8', stdio: 'pipe' }).trim()

/** Orca's default colours, dark and light. */
const THEMES = {
  dark: '--orca-background:#0a0a0a;--orca-foreground:#fafafa;--orca-card:#171717;--orca-card-foreground:#fafafa;--orca-popover:#171717;--orca-popover-foreground:#fafafa;--orca-primary:#e5e5e5;--orca-primary-foreground:#171717;--orca-secondary:#262626;--orca-secondary-foreground:#fafafa;--orca-muted-foreground:#a1a1a1;--orca-accent:#262626;--orca-destructive:#ff6467;--orca-ring:#737373',
  light: '--orca-background:#ffffff;--orca-foreground:#0a0a0a;--orca-card:#ffffff;--orca-card-foreground:#0a0a0a;--orca-popover:#ffffff;--orca-popover-foreground:#0a0a0a;--orca-primary:#171717;--orca-primary-foreground:#fafafa;--orca-secondary:#f5f5f5;--orca-secondary-foreground:#171717;--orca-muted-foreground:#737373;--orca-accent:#f5f5f5;--orca-destructive:#e7000b;--orca-ring:#a1a1a1'
}

/** What `window.orca` offers a panel, answered over HTTP. */
const BRIDGE = `
const listeners = {}
const on = (name, run) => ((listeners[name] ??= []).push(run), { dispose() {} })
const call = async (what, name, input) => {
  const r = await fetch('/rpc', { method: 'POST', body: JSON.stringify({ what, name, input }) })
  const body = await r.json()
  if (!r.ok) throw Object.assign(new Error(body.message), { code: 'action_failed' })
  return body.value
}
new EventSource('/events').onmessage = (e) => { const { name, payload } = JSON.parse(e.data); for (const run of listeners[name] ?? []) run(payload) }
window.orca = { on, plugin: { on, request: (name, input) => call('request', name, input) },
  storage: { get: (key) => call('get', key), set: (key, value) => call('set', key, value) } }`

export async function startPreview({ port = 4900 } = {}) {
  const work = mkdtempSync(join(tmpdir(), 'orca-taiga-preview-'))
  await build({ entryPoints: [join(root, 'src/worker.ts')], bundle: true, platform: 'node', format: 'esm', outfile: join(work, 'worker.mjs'), logLevel: 'error' })
  const { default: activate } = await import(pathToFileURL(join(work, 'worker.mjs')).href)

  git(work, 'init', '-q', '--bare', 'remote.git')
  git(work, 'init', '-qb', 'main', 'shop')
  const shop = join(work, 'shop')
  git(shop, 'commit', '-q', '--allow-empty', '-m', 'start')
  git(shop, 'remote', 'add', 'origin', join(work, 'remote.git'))
  git(shop, 'push', '-q', 'origin', 'main')

  const [store, secrets, handlers, events, streams] = [new Map(), new Map(), new Map(), new Map(), new Set()]
  const workspaces = []
  let focused = null
  const send = (name, payload) => { for (const stream of streams) stream.write(`data: ${JSON.stringify({ name, payload })}\n\n`) }
  const kv = (map) => ({ get: async (k) => structuredClone(map.get(k) ?? null), set: async (k, v) => void map.set(k, structuredClone(v)), delete: async (k) => void map.delete(k) })
  const host = {
    'workspace.list': () => ({ workspaces }),
    'workspace.readContext': () => focused && { workspaceId: focused.id, branch: focused.branch, displayName: focused.name, terminals: [] },
    'project.list': () => ({ projects: [{ id: 'shop', hostId: 'local', name: 'acme-shop', kind: 'git', hidden: false }, { id: 'api', hostId: 'local', name: 'acme-api', kind: 'git', hidden: false }] }),
    'workspace.create': ({ projectId, name, prompt, agent }) => {
      const path = join(work, name)
      git(shop, 'worktree', 'add', '-q', '-b', name, path)
      focused = { id: `w${workspaces.length + 1}`, kind: 'worktree', name, projectId, agent, path, branch: `refs/heads/${name}`, hostId: 'local', prompt }
      workspaces.push(focused)
      return { workspaceId: focused.id }
    },
    'workspace.open': () => null,
    'notifications.show': () => ({ delivered: true })
  }
  activate({
    log: (message) => process.env.DEBUG && console.log(message),
    storage: kv(store),
    secrets: kv(secrets),
    host: { call: async (name, input) => host[name](input) },
    events: { on: (name, run) => events.set(name, run) },
    panels: { handle: (name, run) => handlers.set(name, run), post: async (name, payload) => send(name, payload) }
  })

  const TYPES = { '.html': 'text/html', '.css': 'text/css', '.js': 'text/javascript', '.png': 'image/png' }
  const server = createServer(async (req, res) => {
    const url = new URL(req.url, 'http://x')
    const reply = (status, type, body) => (res.writeHead(status, { 'content-type': type }), res.end(body))
    try {
      if (url.pathname === '/events') {
        res.writeHead(200, { 'content-type': 'text/event-stream' })
        streams.add(res)
        return void req.on('close', () => streams.delete(res))
      }
      if (url.pathname === '/rpc') {
        let text = ''
        for await (const chunk of req) text += chunk
        const { what, name, input } = JSON.parse(text)
        const value = what === 'request' ? await handlers.get(name)(input) : what === 'get' ? (store.get(name) ?? null) : void store.set(name, input)
        return reply(200, 'application/json', JSON.stringify({ value: value ?? null }))
      }
      if (url.pathname === '/') return void res.writeHead(302, { location: `/src/ui/index.html${url.search}` }).end()
      const file = resolve(root, `.${url.pathname}`)
      if (!file.startsWith(join(root, 'src/')) && !file.startsWith(join(root, 'assets/'))) return reply(404, 'text/plain', '')
      if (file.endsWith('main.tsx')) {
        const out = await build({ entryPoints: [file], bundle: true, write: false, format: 'esm', tsconfigRaw: '{}', jsx: 'automatic', jsxImportSource: 'orca', alias: { 'orca/jsx-runtime': join(root, 'src/ui/jsx-runtime.js') }, logLevel: 'error' })
        return reply(200, 'text/javascript', out.outputFiles[0].text)
      }
      let body = readFileSync(file)
      if (file.endsWith('index.html')) {
        const theme = url.searchParams.get('theme') === 'light' ? 'light' : 'dark'
        body = String(body).replace('<html lang="en">', `<html lang="en" class="${theme}" style="${THEMES[theme]};--orca-radius:10px;--orca-font-sans:Geist,Inter,system-ui,sans-serif">`).replace('<script', `<script>${BRIDGE}</script><script`)
      }
      reply(200, TYPES[extname(file)] ?? 'text/plain', body)
    } catch (error) {
      reply(500, 'application/json', JSON.stringify({ message: error.message }))
    }
  })
  await new Promise((ready) => server.listen(port, '127.0.0.1', ready))
  return {
    url: `http://localhost:${server.address().port}`,
    workspaces,
    /** Plays the agent: commits, writes its report, and tells the worker it is done. */
    async finishAgent(workspace, report) {
      writeFileSync(join(workspace.path, 'change.txt'), report)
      git(workspace.path, 'add', '.')
      git(workspace.path, 'commit', '-qm', report.split('\n')[0])
      writeFileSync(join(workspace.path, '.orca-taiga/report.md'), report)
      await events.get('agent.status.changed')({ workspaceId: workspace.id, paneKey: 'p', state: 'done', receivedAt: Date.now() })
    },
    close: () => (server.closeAllConnections(), server.close())
  }
}

if (process.argv[1] === import.meta.filename) console.log(`Preview on ${(await startPreview()).url} (add ?theme=light)`)
