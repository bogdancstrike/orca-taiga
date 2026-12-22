// The panel's page. Orca compiles this file when it loads it: there is no build step.
import * as state from '../state'
import { isInsecure } from '../taiga/url'
import { ItemBar, ItemPage } from './item'
import { Button, Field, Loading } from './parts'
import { loadSaved, onChange, plugin, read, set } from './store'
import { render } from './vendor/preact.js'
import { TopBar, Work } from './work'

function App() {
  const me = read(state.session)
  if (me === undefined) return <main class="page"><Loading label="Loading Taiga" rows={8} /></main>
  if (me === null) return <main class="page"><Login /></main>
  const open = read(state.trail).at(-1)
  return (
    <>
      {open ? <ItemBar /> : <TopBar me={me} />}
      <main class="page" key={open ? `${open.type}-${open.id}` : 'work'}>
        <Notice />
        {open ? <ItemPage /> : <Work me={me} />}
      </main>
    </>
  )
}

function Notice() {
  const notice = read(state.notice)
  if (!notice) return null
  const { retry } = notice
  return (
    <div class={`note ${notice.tone === 'danger' ? 'bad' : notice.tone === 'warning' ? 'warn' : 'good'}`} role={notice.tone === 'danger' ? 'alert' : 'status'}>
      <span class="grow">{notice.text}</span>
      {retry && <Button onPress={() => (set(state.notice, null), retry())}>Try again</Button>}
      <Button kind="ghost" icon="close" title="Dismiss" onPress={() => set(state.notice, null)} />
    </div>
  )
}

function Login() {
  const [address, username, password, busy] = [read(state.address), read(state.username), read(state.password), read(state.busy)]
  return (
    <form class="login" onSubmit={(e) => (e.preventDefault(), void state.logIn())}>
      <img src="../../assets/icon.png" alt="" width={56} height={56} />
      <h1>Log in to Taiga</h1>
      <p class="quiet">Your password goes to your Taiga server once and is not stored.</p>
      <Field label="Taiga address"><input placeholder="https://taiga.example.com" value={address} onInput={(e) => set(state.address, e.currentTarget.value)} /></Field>
      {isInsecure(address) && <p class="note warn">This address uses http://, so your password would be sent unencrypted.</p>}
      <Field label="Username or email"><input autocomplete="username" value={username} onInput={(e) => set(state.username, e.currentTarget.value)} /></Field>
      <Field label="Password"><input type="password" autocomplete="current-password" value={password} onInput={(e) => set(state.password, e.currentTarget.value)} /></Field>
      <Notice />
      <button class="button primary" type="submit" disabled={busy || !address.trim() || !username.trim() || !password}>{busy ? 'Logging in…' : 'Log in'}</button>
    </form>
  )
}

const root = document.getElementById('app') as HTMLElement

// The list is drawn anew after an item; put it back where the person left it.
const scroller = () => [document.querySelector('.page'), document.querySelector('.board')]
let place: { top: number; left: number } | null = null
let wasOpen = false
function draw(): void {
  const isOpen = read(state.trail).length > 0
  if (isOpen && !wasOpen) place = { top: scroller()[0]?.scrollTop ?? 0, left: scroller()[1]?.scrollLeft ?? 0 }
  render(<App />, root)
  if (!isOpen && wasOpen && place) {
    const [page, board] = scroller()
    if (page) page.scrollTop = place.top
    if (board) board.scrollLeft = place.left
  }
  wasOpen = isOpen
}
draw()

// Back with the keyboard and with a mouse's own back button.
window.addEventListener('keydown', (e) => {
  if (read(state.trail).length === 0) return
  const typing = (e.target as Element).closest?.('input, textarea, select')
  if ((e.key === 'Escape' || (e.altKey && e.key === 'ArrowLeft')) && !typing) {
    e.preventDefault()
    state.back()
  }
})
window.addEventListener('mouseup', (e) => {
  if (e.button === 3 && read(state.trail).length > 0) state.back()
})

await loadSaved()
onChange(draw)
plugin().on('work.agentFailed', ({ message }) => set(state.notice, { tone: 'warning', text: message }))
plugin().on('work.changed', ({ run }) => state.runChanged(run))
orca.on('workspace.changed', () => void state.loadHere())
void state.restore()
