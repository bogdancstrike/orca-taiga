<p align="center">
  <img src="assets/icon.png" width="112" alt="Taiga for Orca logo: three pine trees above an orca breaking the surface">
</p>

<h1 align="center">Taiga for Orca</h1>

<p align="center">
  <em>Unofficial community plugin. Not affiliated with Taiga or Orca.</em>
</p>

<p align="center">
  <strong>Your Taiga boards, sprints, epics and issues in Orca's sidebar. Drag cards, tick criteria, and hand a story to an agent. When it finishes, the pull request is opened and Taiga is updated.</strong>
</p>

<p align="center">
  <img alt="Orca 1.4.291 or newer" src="https://img.shields.io/badge/Orca-%E2%89%A5%201.4.291-0B2B33">
  <img alt="Taiga 6" src="https://img.shields.io/badge/Taiga-6-83EEDE">
  <img alt="TypeScript" src="https://img.shields.io/badge/TypeScript-5-3178C6?logo=typescript&logoColor=white">
  <img alt="Preact" src="https://img.shields.io/badge/Preact-10-673AB8?logo=preact&logoColor=white">
  <img alt="Node.js worker" src="https://img.shields.io/badge/Node.js-worker-5FA04E?logo=nodedotjs&logoColor=white">
  <img alt="Works with 28 coding agents" src="https://img.shields.io/badge/coding%20agents-28-D97757">
  <img alt="Docker for development" src="https://img.shields.io/badge/Docker-dev%20Taiga-2496ED?logo=docker&logoColor=white">
  <img alt="Tested with Playwright" src="https://img.shields.io/badge/Playwright-UI%20tests-2EAD33">
  <img alt="Version" src="https://img.shields.io/badge/version-0.2.5-informational">
  <a href="https://orca.dev/plugins/bogdancstrike/orca-taiga"><img alt="On the Orca plugin directory" src="https://img.shields.io/badge/Orca%20plugins-listed-0B2B33"></a>
  <a href="LICENSE"><img alt="MIT license" src="https://img.shields.io/badge/license-MIT-blue"></a>
</p>

<p align="center">
  <a href="https://orca.dev/plugins/bogdancstrike/orca-taiga"><strong>Get it on orca.dev</strong></a> ·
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

[![The DEMO board with two swimlanes; the card Biometric login is being dragged from In progress to Ready for test](docs/screenshots/kanban.png)](docs/screenshots/kanban.png)

## Screenshots

Demo projects from [`dev/taiga`](dev/taiga), retaken with `npm run screenshots`. The pull request shown is a sample. Select one to see it full size.

| A story | Start work |
| --- | --- |
| [![A story: acceptance criteria as checkboxes, tasks, and a column with status, people, sprint, due date and tags](docs/screenshots/story.png)](docs/screenshots/story.png) | [![The start form, asking which repository the project belongs to](docs/screenshots/start.png)](docs/screenshots/start.png) |
| **The agent has finished** | **Active sprint** |
| [![The story after the agent finished: pull request link, new status, and the report as a Taiga comment](docs/screenshots/agent.png)](docs/screenshots/agent.png) | [![The active sprint with progress, stories and their tasks](docs/screenshots/sprint.png)](docs/screenshots/sprint.png) |
| **Issues** | **In a narrow sidebar** |
| [![Issues grouped by status, with priorities](docs/screenshots/issues.png)](docs/screenshots/issues.png) | <img src="docs/screenshots/narrow.png" width="280" alt="The same story at 390 pixels wide, in one column"> |

## Features

**From story to pull request**

- **Start work** creates a branch and Git worktree in Orca and starts your agent with the
  description and acceptance criteria. If it isn't clear which repository a project belongs to, it asks once and remembers.
- **When the agent finishes**, the plugin pushes the branch, opens the pull request, comments on the Taiga item **as you**
  and moves the card. If something is in the way, it says what and lets you decide.

- **Pick your agent:** any that tells Orca when it finishes ([the list](src/agents.ts)). It has to be installed on the machine it runs on.

**Your boards**

- **Drag cards** between columns, swimlanes and positions, or use `Alt` + arrow keys. WIP limits are shown.
- **Kanban, sprints, backlog, issues and epics**, for every project you are a member of.
- **People and details on every card**: assignees, tags, points, due date, tasks done, comments.
- **Filters** by assignee, status and priority, plus text or `#ref` search.

**Each item**

- **Edit** title, description, status, assignee, sprint, swimlane, due date and tags. **Mark done** in one press.
- **Tick checkboxes** in the description, or turn plain acceptance criteria into a checklist.
- **Comment**, and edit or delete your own comments. **Create** stories, tasks and issues.
- An edit made meanwhile by someone else is **never overwritten**.

Works with any Taiga 6 server. Log in with your Taiga account.

## Install

You need Orca 1.4.291 or newer. To have pull requests opened for you, also the [GitHub CLI](https://cli.github.com), logged in.

**From the Orca plugin directory (recommended)**

1. Open **[orca.dev/plugins/bogdancstrike/orca-taiga](https://orca.dev/plugins/bogdancstrike/orca-taiga)**.
2. Press **Open in Orca**. Orca opens on this plugin.
3. Press **Install**, read the access it asks for, and approve it.

**From inside Orca**

1. Open **Settings → Plugins**.
2. The first time only, choose **Add marketplace** and enter the URL
   `https://github.com/stablyai/orca-community-plugins.git` with the ref `main`.
3. Search for **Taiga (Unofficial)** and choose **Install**.

**From a terminal**

```bash
orca plugin install https://github.com/bogdancstrike/orca-taiga
```

Orca lists the access the plugin asks for and prints the command that approves it. On Linux, outside
an Orca terminal, the command is `orca-ide`.

## Use

1. Open a workspace in Orca and click the board icon in the right sidebar. (The sidebar is hidden on full pages such as Tasks.)
2. Enter your Taiga address, username and password.
3. Pick a project and a view. Drag cards, or open one.
4. Press **Start work**, check the repository and agent, and press **Create workspace**.
5. Carry on with something else. A notification tells you when the pull request is open, or what the agent needs.

To go back from an item: the button at the top left, `Esc`, or your mouse's back button.

**Acceptance criteria** come from the description: the text under a heading or bold line named
*Acceptance criteria* or *Definition of done*. Without one, the agent gets the whole description.

## Security

- Your password goes to your Taiga server once and is never stored. Session tokens are kept in Orca's
  encrypted secrets and never reach the panel or the logs.
- The form warns before a password would travel over plain `http://`, and redirects are refused so
  credentials cannot be sent on to another host.
- Task text is passed to the agent marked as untrusted data. It is still text other people wrote:
  read a story before you start an agent on it.
- **The agent never gets your Taiga login.** It leaves a report in its worktree, and the plugin posts it.
- Branches are never force-pushed, and `main`, `master` and the base branch are never pushed to.
- The plugin runs as a Node.js process with your user's access, as every Orca worker plugin does. It
  asks to read, open and create workspaces, to start agents and see when they finish, and to show notifications. Orca's approval text for workspace access also mentions terminals; the plugin never reads or types in them.

## Limits

- Taiga is a **sidebar panel**, not a tab in Orca's Tasks page beside Jira and Linear. Orca reserves
  that extension point and plugins cannot use it yet ([why](docs/adr/0001-sidebar-panel.md)).
- Pull requests are opened on GitHub only, and only for repositories on your computer. Elsewhere the branch can still be pushed and reported.
- One Taiga account at a time. Accounts that only log in through GitHub, GitLab or LDAP are not supported.
- Only issues have a priority in Taiga, so the priority filter appears under Issues.
- Lists show at most 1,000 items, and say so when there are more.
- Tested against Taiga 6 on Linux. Taiga Cloud, macOS and Windows are untested.

## Development

There is no build step: Orca compiles the TypeScript when it loads the plugin.

```bash
npm install                 # types and test tools
npm run taiga               # Taiga on http://localhost:9000 with ACME and DEMO (needs Docker)
orca plugin dev load .      # load into Orca; edits reload by themselves

npx tsc -p .                # types
orca plugin test .          # unit, worker and delivery tests
npm run test:ui             # the panel in Chrome against the local Taiga
npm run preview             # the panel in a browser, without Orca
TAIGA_LIVE=1 orca plugin test .   # also the real worker against the local Taiga
npm run screenshots         # retake the pictures above
```

The local Taiga's login is `admin` / `orca-dev-only`. It listens on your computer only. Remove it with
`docker compose -f dev/taiga/docker-compose.yml down -v`.

| Path | What it is |
| --- | --- |
| [`src/ui/`](src/ui) | Screens, dragging, styles |
| [`src/delivery.ts`](src/delivery.ts), `git.ts`, `runs.ts` | From finished agent to pull request and comment |
| [`src/state.ts`](src/state.ts) | Panel state and actions |
| [`src/worker.ts`](src/worker.ts) | Network, secrets, workspaces and agents |
| [`src/taiga/`](src/taiga) | Taiga REST client; knows nothing about Orca |
| `src/board.ts`, `launch.ts`, `links.ts` | View logic, agent prompt, branch and PR links |
| [`docs/`](docs/README.md) | Specifications |

## License

[MIT](LICENSE). Includes [Preact](https://preactjs.com) ([MIT](src/ui/vendor/preact.LICENSE)). Not affiliated with Taiga or Orca.
