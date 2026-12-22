# 05 Test plan

| Level | Command | Covers |
| --- | --- | --- |
| Types | `npx tsc -p .` | Panel/worker contract |
| Unit | `orca plugin test .` | Client, mapping, board logic, prompt, links, worker; delivery with real Git repositories and a stand-in `gh` |
| Panel | `npm run test:ui` | The whole page and worker in Chrome against `dev/taiga` |
| Live API | `TAIGA_LIVE=1 orca plugin test .` | The real worker against `dev/taiga` |
| In Orca | `orca plugin dev load .`, then `orca plugin shot` | The acceptance list below |

## Acceptance in Orca, with ACME (Scrum) and DEMO (Kanban)

| # | Check | Requirement |
| --- | --- | --- |
| A1 | Log in to `http://localhost:9000` | R1, R2 |
| A2 | The picker offers ACME and DEMO; switching changes the views | R3 |
| A3 | DEMO shows columns with 14 stories, lanes and an exceeded WIP limit | R4 |
| A4 | ACME opens on Sprint 2 with stories, tasks, a storyless task and an issue | R5 |
| A5 | ACME backlog lists the three unplanned stories | R6 |
| A6 | An epic, story, task and issue each open | R7 |
| A7 | Assignee, status and priority filters narrow the list | R8 |
| A8 | *Start work* creates a branch and worktree; the agent receives the criteria | R9, R10 |
| A9 | A status change and a comment made in Orca appear in Taiga | R11 |
| A10 | A linked branch and PR appear in Taiga and are read back | R12 |
| A11 | A finished agent leads to a pull request, a comment and a status change | R13 |
| A12 | A card dragged to another cell or position is there in Taiga | R14 |
| A13 | Ticks, edits, tags, comments and new items made in the panel are in Taiga | R15, R16, R17 |
| A14 | With two repositories and no earlier choice, *Start work* asks | R19 |

Failure paths covered by automated tests: wrong password, expired token with several requests in
flight, failed refresh, version conflict, redirect, non-Taiga server, list cut at the cap, prompt
over the limit, workspace created but a later step failing, agent stopping without a report, uncommitted files,
rejected push, `gh` failing, item closed meanwhile, description edited meanwhile.
