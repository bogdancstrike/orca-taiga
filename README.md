<p align="center">
  <img src="assets/icon.png" width="112" alt="Taiga for Orca logo: three pine trees above an orca breaking the surface">
</p>

<h1 align="center">Taiga for Orca</h1>

<p align="center">
  <strong>Your Taiga boards, sprints, epics and issues in Orca's sidebar. Open a story, press one button, and Claude Code starts on it in its own Git worktree.</strong>
</p>

<p align="center">
  <img alt="Orca 1.4.291 or newer" src="https://img.shields.io/badge/Orca-%E2%89%A5%201.4.291-0B2B33">
  <img alt="Taiga 6" src="https://img.shields.io/badge/Taiga-6-83EEDE">
  <img alt="TypeScript" src="https://img.shields.io/badge/TypeScript-5-3178C6?logo=typescript&logoColor=white">
  <img alt="TSX panel" src="https://img.shields.io/badge/UI-Orca%20components%20(TSX)-0F766E">
  <img alt="Node.js worker" src="https://img.shields.io/badge/Node.js-worker-5FA04E?logo=nodedotjs&logoColor=white">
  <img alt="Claude Code" src="https://img.shields.io/badge/Claude%20Code-hand--off-D97757?logo=anthropic&logoColor=white">
  <img alt="Docker for development" src="https://img.shields.io/badge/Docker-dev%20Taiga-2496ED?logo=docker&logoColor=white">
  <img alt="No runtime dependencies" src="https://img.shields.io/badge/dependencies-0-brightgreen">
  <img alt="Version" src="https://img.shields.io/badge/version-0.1.0-informational">
  <a href="LICENSE"><img alt="MIT license" src="https://img.shields.io/badge/license-MIT-blue"></a>
</p>

<p align="center">
  <a href="#screenshots">Screenshots</a> ·
  <a href="#features">Features</a> ·
  <a href="#install">Install</a> ·
  <a href="#use">Use</a> ·
  <a href="#security">Security</a> ·
  <a href="#limits">Limits</a> ·
  <a href="#development">Development</a> ·
  <a href="docs/README.md">Specs</a>
</p>

---

[![The Taiga panel, widened, on the DEMO project's Kanban board: five columns, with In progress over its WIP limit](docs/screenshots/kanban.png)](docs/screenshots/kanban.png)

## Screenshots

Taken from Orca with the demo projects in [`dev/taiga`](dev/taiga). Select one to see it full size.

| Active sprint | Story with acceptance criteria |
| --- | --- |
| [![The ACME project's active sprint: progress, stories with their tasks](docs/screenshots/sprint.png)](docs/screenshots/sprint.png) | [![A story with status, assignee, its epic and its acceptance criteria](docs/screenshots/story.png)](docs/screenshots/story.png) |
| **Start work in a worktree** | **Issues with priorities** |
| [![The start form: repository, base branch, agent and instructions](docs/screenshots/start.png)](docs/screenshots/start.png) | [![The ACME project's issues with their priorities](docs/screenshots/issues.png)](docs/screenshots/issues.png) |

## Features

- **Any Taiga 6 server**, self-hosted or Taiga Cloud. Log in with your Taiga account.
- **All your projects** in one picker. Each shows the views its Taiga modules enable.
- **Kanban** with swimlanes and WIP limits, side by side or stacked.
- **Sprints** open on the active one: stories with their tasks, storyless tasks, issues and progress. **Backlog** beside it.
- **Epics, stories, tasks and issues** open with description, acceptance criteria, parent, children and comments.
- **Filters** by assignee, status and priority, plus text or `#ref` search.
- **Start work** creates a branch and Git worktree in Orca, then starts Claude Code (or Codex, Gemini CLI, OpenCode) with the acceptance criteria and description.
- **Write back**: change status and assignee, and comment. An edit made meanwhile by someone else is never overwritten.
- **Branches and pull requests** linked as Taiga comments, so the whole team sees them.

## Install

You need Orca 1.4.291 or newer.

```bash
orca plugin install https://github.com/bogdancstrike/orca-taiga
```

Orca lists the access the plugin asks for and prints the command that approves it. On Linux, outside
an Orca terminal, the command is `orca-ide`.

## Use

1. Open a workspace in Orca and click the board icon in the right sidebar. (The sidebar is hidden on full pages such as Tasks.)
2. Enter your Taiga address, username and password.
3. Pick a project and a view, then open a card.
4. Press **Start work**, choose the repository and agent, and press **Create workspace**.
5. When the pull request exists, press **Find PR** (needs the [GitHub CLI](https://cli.github.com)) or paste its address.

**Acceptance criteria** come from the description: the text under a heading or bold line named
*Acceptance criteria* or *Definition of done*. Without one, the agent gets the whole description.

## Security

- Your password goes to your Taiga server once and is never stored. Session tokens are kept in Orca's
  encrypted secrets and never reach the panel or the logs.
- The form warns before a password would travel over plain `http://`, and redirects are refused so
  credentials cannot be sent on to another host.
- Task text is passed to the agent marked as untrusted data. It is still text other people wrote:
  read a story before you start an agent on it.
- The plugin runs as a Node.js process with your user's access, as every Orca worker plugin does. It
  asks to read, open and create workspaces and to start agents. It does not ask to read or type in terminals.

## Limits

- Taiga is a **sidebar panel**, not a tab in Orca's Tasks page beside Jira and Linear. Orca reserves
  that extension point and plugins cannot use it yet ([why](docs/adr/0001-sidebar-panel.md)).
- One Taiga account at a time. Accounts that only log in through GitHub, GitLab or LDAP are not supported.
- Only issues have a priority in Taiga, so the priority filter appears under Issues.
- Lists show at most 1,000 items, and say so when there are more.
- Tested against Taiga 6 on Linux. Taiga Cloud, macOS and Windows are untested.

## Development

There is no build step: Orca compiles the TypeScript when it loads the plugin.

```bash
npm install                 # type checking only
npm run taiga               # Taiga on http://localhost:9000 with ACME and DEMO (needs Docker)
orca plugin dev load .      # load into Orca; edits reload by themselves

npx tsc -p .                # types
orca plugin test .          # unit, panel and worker tests
TAIGA_LIVE=1 orca plugin test .   # also the real worker against the local Taiga
orca plugin check .         # draws every screen within Orca's limits
```

The local Taiga's login is `admin` / `orca-dev-only`. It listens on your computer only. Remove it with
`docker compose -f dev/taiga/docker-compose.yml down -v`.

| Path | What it is |
| --- | --- |
| [`src/panel.tsx`](src/panel.tsx), `list-view.tsx`, `item-view.tsx` | Screens |
| [`src/state.ts`](src/state.ts) | Panel state and actions |
| [`src/worker.ts`](src/worker.ts) | Network, secrets, workspaces and agents |
| [`src/taiga/`](src/taiga) | Taiga REST client; knows nothing about Orca |
| `src/board.ts`, `launch.ts`, `links.ts` | View logic, agent prompt, branch and PR links |
| [`docs/`](docs/README.md) | Specifications |

## License

[MIT](LICENSE). Not affiliated with Taiga or Orca.
