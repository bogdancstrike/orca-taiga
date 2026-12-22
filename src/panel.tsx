// The Taiga panel. Orca compiles this file when it loads it: there is no build step.
import { Button, Callout, Heading, Image, Input, Row, Skeleton, Stack, Text, plugin, read, set, type PanelContext } from 'orca'
import { ItemView } from './item-view'
import { Header, ListView } from './list-view'
import * as state from './state'
import { isInsecure } from './taiga/url'

export function setup(ctx: PanelContext): void {
  ctx.subscriptions.push(plugin.on('work.agentFailed', ({ message }) => set(state.notice, { tone: 'warning', text: message })))
  ctx.subscriptions.push(plugin.on('work.changed', ({ run }) => state.runChanged(run)))
  void state.restore()
}

export default function Panel() {
  const me = read(state.session)
  if (me === undefined) return <Skeleton shape="text" lines={6} label="Loading Taiga" />
  if (me === null) return <Login />
  return (
    <Stack gap="sm">
      <Header me={me} />
      <Notice />
      {read(state.trail).length > 0 ? <ItemView /> : <ListView me={me} />}
    </Stack>
  )
}

function Notice() {
  const notice = read(state.notice)
  if (!notice) return null
  const { retry } = notice
  return (
    <Callout tone={notice.tone}>
      <Stack gap="xs">
        <Text size="sm">{notice.text}</Text>
        {retry && (
          <Row>
            <Button
              size="sm"
              variant="outline"
              onPress={() => {
                set(state.notice, null)
                retry()
              }}
            >
              Try again
            </Button>
          </Row>
        )}
      </Stack>
    </Callout>
  )
}

function Login() {
  const address = read(state.address)
  const username = read(state.username)
  const password = read(state.password)
  const busy = read(state.busy)
  const submit = () => void state.logIn()
  return (
    <Stack gap="md">
      <Row gap="sm">
        <Image src="assets/icon.png" alt="" size="xs" rounded />
        <Heading level={2}>Taiga</Heading>
      </Row>
      <Text muted size="sm">
        Log in with your Taiga account. Your password is sent to your Taiga server once and is not stored.
      </Text>
      <Input label="Taiga address" placeholder="https://taiga.example.com" value={address} onChange={(v) => set(state.address, v)} />
      {isInsecure(address) && <Callout tone="warning">This address uses http://, so your password would be sent unencrypted.</Callout>}
      <Input label="Username or email" value={username} onChange={(v) => set(state.username, v)} />
      <Input label="Password" type="password" value={password} onChange={(v) => set(state.password, v)} onSubmit={submit} />
      <Notice />
      <Button disabled={busy || !address.trim() || !username.trim() || !password} onPress={submit}>
        {busy ? 'Logging in…' : 'Log in'}
      </Button>
    </Stack>
  )
}
