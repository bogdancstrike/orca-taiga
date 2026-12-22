# 01 Product specification

## Problem

Orca shows GitHub, GitLab, Linear and Jira work beside your agents, but not Taiga. People who plan
in Taiga copy task text into prompts, name branches by hand, and go back to the browser to move cards.

## Goal

From Orca's sidebar: pick a Taiga project, see its board or sprint, open a card, start a coding agent on
it in its own Git worktree, and have the result, a pull request and a comment, arrive in Taiga by itself.

## Requirements

| Id | Requirement |
| --- | --- |
| R1 | **Self-hosted instances.** Any Taiga 6 address works, including one under a sub-path, plus Taiga Cloud (`tree.taiga.io`). |
| R2 | **Login with a Taiga account.** Username or email and password. The password is never stored. |
| R3 | **Multiple projects.** Every project the user is a member of is listed; the choice is remembered. |
| R4 | **Kanban.** Stories in status columns, in board order, with swimlanes and WIP limits. |
| R5 | **Sprints.** The active sprint opens by default; any other sprint can be picked. Shows stories with their tasks, tasks without a story, sprint issues and progress. |
| R6 | **Backlog.** Stories that belong to no sprint, in backlog order. |
| R7 | **Epics, stories, tasks and issues.** Each type can be listed (tasks inside sprint/story) and opened. |
| R8 | **Filters.** By assignee, status and priority, plus text or `#ref` search. |
| R9 | **Worktrees.** Create an Orca workspace (branch + Git worktree) from any item. |
| R10 | **Agent hand-off.** Start any agent that reports to Orca when it finishes (28, Claude Code by default) in it with the description and acceptance criteria. |
| R11 | **Write back.** Change status and assignee, and add comments. |
| R12 | **Links.** Attach a branch and a pull request to an item, visible to the whole team in Taiga. |
| R13 | **Delivery.** When the agent finishes: push the branch, open a pull request, comment on the item as the logged-in user and move it to the chosen status. |
| R14 | **Move cards.** Drag a card to another column, swimlane or position; the same from the keyboard. |
| R15 | **Edit.** Title, description, tags, due date, sprint and swimlane; tick checkboxes in the description; mark done. |
| R16 | **Comments.** Add, and edit or delete one's own. |
| R17 | **Create.** Stories, issues, and tasks of a story. |
| R18 | **Context at a glance.** Cards and items show people, tags, estimate, due date, task progress and comment count. |
| R19 | **Repository.** When it is not known which repository a project belongs to, ask before starting, and remember the answer. |

Views follow the project: Kanban, Sprint/Backlog, Issues and Epics appear only when that Taiga module
is enabled in the project.

### Priority

In Taiga only **issues** have a priority. Stories, tasks and epics do not. The priority filter is
therefore offered in the Issues view only, instead of silently hiding every story.

### Acceptance criteria

Taiga has no such field; teams write them in the description. The plugin takes the text under a
heading (or bold line) named *Acceptance criteria* or *Definition of done*, up to the next heading of
the same or a higher level. When none is found the agent gets the whole description and no
invented criteria.

### Links

Taiga has no branch or PR field for stories and tasks. A link is stored as a comment in a fixed form
(`**Branch:** ...`, `**Pull request:** ...`), so teammates see it in Taiga and the plugin reads it back.

### Which repository

Order: the last choice for the item, then for its parent, then for the Taiga project; else the only repository in Orca;
else the one with the same name as the project. Otherwise the form asks, and *Create workspace* stays disabled. It never guesses.

### Delivery

Runs only for repositories on this computer. It never force-pushes and never pushes to `main`, `master` or the base branch.
Uncommitted files or a failed step stop it, with the reason and the choices *Try again*, *Deliver without them* and
*Without a pull request*. An item closed in the meantime is not moved.

## Out of scope for 0.2

- A tab inside Orca's own Tasks page (not possible for plugins today, see ADR 0001).
- Several Taiga accounts at once; SSO-only accounts (GitHub, GitLab, LDAP login).
- Deleting items, changing story points, uploading attachments, reordering the backlog, wiki.
- Pull requests on hosts other than GitHub. The branch is still pushed and reported.
- Real-time updates over Taiga's websocket. The view refreshes on open, on demand and after a change.
