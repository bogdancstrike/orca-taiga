# 01 Product specification

## Problem

Orca shows GitHub, GitLab, Linear and Jira work beside your agents, but not Taiga. People who plan
in Taiga copy task text into prompts, name branches by hand, and go back to the browser to move cards.

## Goal

From Orca's sidebar: pick a Taiga project, see its board or sprint, open a card, start Claude Code on
it in its own Git worktree, and report back to Taiga.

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
| R10 | **Agent hand-off.** Start Claude Code (or another agent) in it with the description and acceptance criteria. |
| R11 | **Write back.** Change status and assignee, and add comments. |
| R12 | **Links.** Attach a branch and a pull request to an item, visible to the whole team in Taiga. |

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

## Out of scope for 0.1

- A tab inside Orca's own Tasks page (not possible for plugins today, see ADR 0001).
- Several Taiga accounts at once; SSO-only accounts (GitHub, GitLab, LDAP login).
- Creating or deleting items, editing descriptions, story points, drag and drop, attachments, wiki.
- Real-time updates over Taiga's websocket. The view refreshes on open, on demand and after a change.
