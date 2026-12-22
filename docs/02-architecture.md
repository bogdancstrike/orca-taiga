# 02 Architecture

```mermaid
flowchart LR
  subgraph Orca
    P["Panel (HTML, Preact)<br/>state and rendering"] -- "plugin.request" --> W["Worker (Node, TS)"]
    W --> S["secrets / storage"]
    W --> H["Orca host API<br/>workspaces, agents"]
  end
  W -- "REST v1, HTTPS" --> T["Taiga"]
  H -- "agent.status.changed" --> W
  W -- "push" --> R["Git remote"]
  W -. "gh pr list / create" .-> G["GitHub CLI"]
```

Panels have no network access, so all I/O lives in the worker. The panel never sees a token.

## Modules

| File | Responsibility | Depends on |
| --- | --- | --- |
| `src/protocol.ts` | Types shared by panel and worker; request names | nothing |
| `src/taiga/url.ts` | Turns what the user typed into an API base and a web base | nothing |
| `src/taiga/client.ts` | HTTP, auth, token refresh, paging, error codes | `fetch` |
| `src/taiga/map.ts` | Taiga JSON to the compact protocol types | protocol |
| `src/board.ts` | Pure view logic: columns, sprint rows, filters, default sprint | protocol |
| `src/launch.ts` | Workspace name, acceptance criteria, agent prompt | protocol |
| `src/links.ts` | Writes and reads branch / PR link comments | protocol |
| `src/agents.ts` | The agents offered | nothing |
| `src/checklist.ts` | Finds and ticks checkboxes in Markdown | nothing |
| `src/runs.ts` | Agent runs: states, report parsing, pull request and comment text | protocol |
| `src/git.ts` | Inspects and pushes a branch, finds and opens pull requests | `git`, `gh` |
| `src/delivery.ts` | Takes a finished run to pull request, comment and status | runs, git |
| `src/worker.ts` | Request handlers; wires the above to Orca | all but panel |
| `src/state.ts` | Panel state and every action that changes it | protocol, board |
| `src/ui/` | Screens (`work.tsx`, `item.tsx`, `cards.tsx`), dragging, Markdown, styles | state, board |

A worker answer is `{ok, value}` or `{ok, code, message}`: Orca replaces error codes it does not know,
so expected failures such as a version conflict cannot travel as thrown errors.

No build step: Orca transpiles the TypeScript when it loads it. The one dependency, Preact, is in `src/ui/vendor` ([ADR 0002](adr/0002-html-panel.md)).

## Authentication

1. The panel sends address, username and password once. The worker posts them to `/auth`.
2. It keeps `auth_token` and `refresh` in Orca's encrypted secrets, and address, user id and name in
   storage. The password is dropped.
3. On a `401` it refreshes once and retries. Taiga **rotates** refresh tokens and rejects reuse, so
   concurrent requests share one refresh, and the new pair is saved before it is used.
4. If the refresh fails the session is cleared and the panel shows the login form.

## Writes

Every change sends the item's `version`. Taiga answers 400 when someone else changed the item; the
plugin reports a conflict and reloads instead of overwriting. A draft being edited is kept.
Ticking a box sends the line it saw; if that line changed meanwhile, nothing is written. Moves and ticks show at once and are undone if Taiga refuses.

## Starting work (R9, R10)

1. `workspace.create` in the chosen Orca project, named `tg-<ref>-<slug>`.
2. The prompt holds, in this order: instructions, reference and URL, acceptance criteria,
   description, open sub-tasks. Taiga text is fenced and labelled as untrusted data.
3. Orca caps a prompt at 4,096 characters. A longer context goes to a file only the user can read
   (mode 0600), and the prompt points to it. On an SSH host that file would not exist, so the
   description is shortened there and the prompt says so.
4. Orca answers `workspace.create` only after the project's setup ran and the agent took its prompt.
   The worker therefore watches for the new workspace and answers as soon as it exists; an agent that
   fails later is reported to the open panel.
5. If asked: move the item to a chosen status and post the branch link.

A step that fails after the workspace exists is reported as a warning; the workspace is kept.

## Delivery (R13)

```mermaid
sequenceDiagram
  participant A as Agent
  participant O as Orca
  participant W as Worker
  participant T as Taiga
  A->>A: commit, write .orca-taiga/report.md
  A->>O: done
  O->>W: agent.status.changed
  W->>T: check login and item
  W->>W: check branch, push, find or open pull request
  W->>T: comment, move to status
  W->>O: notification
```

`.orca-taiga/` ignores itself in Git. A delivered report is renamed, so later commits plus a new report deliver again
to the same pull request. See [ADR 0003](adr/0003-worker-delivers.md).

## Security

| Risk | Handling |
| --- | --- |
| Credentials over plain HTTP | The form warns for `http://` addresses other than loopback |
| Credentials forwarded by a redirect | Redirects are refused; the user is told to enter the final address |
| Password at rest | Never stored |
| Tokens in the panel or logs | Never sent to either |
| Prompt injection from task text | Fenced as untrusted data; nothing starts without a press |
| Markdown from other people in the panel | Drawn as elements, never as HTML; the frame also has no network |
| Agent misusing the person's Taiga access | It never gets a token |
| Shell injection through branch names | `git` and `gh` run through `execFile` with an argument array |
| Spoofed links in comments | Only `http(s)` URLs are accepted, and Orca confirms before opening |

## Capabilities

`secrets:own`, `storage:own` (session, workspace links), `workspace:read` (projects, focused branch),
`workspace:create` and `agent:launch` (start work), `workspace:write` (open a linked workspace).
`agent:read` (know when it finishes) and `notifications:show` (say what happened).
The plugin never reads or types in terminals, although Orca's approval text for `workspace:read` mentions them.
