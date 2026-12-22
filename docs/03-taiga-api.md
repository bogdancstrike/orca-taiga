# 03 Taiga API

Verified against `taigaio/taiga-back:latest` (Taiga 6) with `dev/taiga`. Base: `<address>/api/v1`; Taiga
Cloud's `https://tree.taiga.io` uses `https://api.taiga.io/api/v1`.

| Purpose | Call |
| --- | --- |
| Log in | `POST /auth` `{type:"normal", username, password}` → `auth_token`, `refresh`, `id` |
| Refresh | `POST /auth/refresh` `{refresh}` → a new `auth_token` **and** `refresh` |
| Projects | `GET /projects?member=<user id>` |
| Project settings | `GET /projects/<id>`: statuses per type, members, priorities, modules, permissions |
| Swimlanes | `GET /swimlanes?project=`: per-lane statuses with their own `wip_limit` |
| Sprints | `GET /milestones?project=` |
| Kanban | `GET /userstories?project=&status__is_archived=false` |
| Sprint | `GET /userstories`, `/tasks`, `/issues` with `project=&milestone=` |
| Backlog | `GET /userstories?project=&milestone=null` |
| Issues, epics | `GET /issues?project=`, `GET /epics?project=` |
| Stories of an epic | `GET /userstories?project=&epic=<id>` |
| Tasks of a story | `GET /tasks?project=&user_story=<id>` |
| One item | `GET /{epics,userstories,tasks,issues}/<id>` (only this has `description`) |
| Comments | `GET /history/{epic,userstory,task,issue}/<id>?type=comment` |
| Change, comment | `PATCH /{type}/<id>` `{version, status \| assigned_to \| comment}` |
| Edit | `PATCH /{type}/<id>` with `subject`, `description`, `tags`, `due_date`, `milestone`, `swimlane` |
| Move a card | `POST /userstories/bulk_update_kanban_order` with status, swimlane and the neighbour before or after |
| Create | `POST /{userstories,tasks,issues}` |
| Edit, delete a comment | `POST /history/<type>/<id>/{edit_comment,delete_comment}?id=<comment>` |

## Behaviour that shaped the design

- **Refresh tokens are single use.** Reusing one answers 401 `token_not_valid`.
- **A stale `version` answers 400** with a `version` key in the body.
- **Comments are a field of a PATCH**, not a resource of their own, so they need `version` too.
- **Paging:** default 30, `page_size` up to 1000. The plugin reads 500 per page and at most 1,000
  items per list, and says so when a list was cut.
- **Stories have `assigned_to` and `assigned_users`.** The assignee filter checks both.
- **With swimlanes, WIP limits live on the lane's status**, not the project's.
- **Tags** are `[name, colour]` pairs.
- **Web URLs:** `<web>/project/<slug>/{epic,us,task,issue}/<ref>`.
- **`total_comments` includes deleted comments**, so the count on a card can be higher than what the item shows.
