// Seeds two demo projects through Taiga's public REST API. Node 20+, no dependencies.
//   ACME: Scrum. Two epics, three sprints (closed, current, next), a backlog, tasks and issues.
//   DEMO: Kanban. One board with two swimlanes and WIP limits.
// A project that already exists is left alone, so re-running never duplicates anything.
const base = `http://localhost:${process.env.TAIGA_PORT ?? 9000}/api/v1`
let token = ''

async function api(method, path, body) {
  const res = await fetch(base + path, {
    method,
    headers: {
      'content-type': 'application/json',
      'x-disable-pagination': 'True',
      ...(token && { authorization: `Bearer ${token}` })
    },
    body: body && JSON.stringify(body)
  })
  const text = await res.text()
  if (!res.ok) throw new Error(`${method} ${path} -> ${res.status} ${text.slice(0, 300)}`)
  return text ? JSON.parse(text) : null
}

const day = (offset) => new Date(Date.now() + offset * 864e5).toISOString().slice(0, 10)
const byName = (list, name) => {
  const hit = list.find((x) => x.name === name)
  if (!hit) throw new Error(`no "${name}" in ${list.map((x) => x.name)}`)
  return hit.id
}

const login = await api('POST', '/auth', {
  type: 'normal',
  username: process.env.TAIGA_USER ?? 'admin',
  password: process.env.TAIGA_PASS ?? 'orca-dev-only'
})
token = login.auth_token
const me = login.id

async function createProject(name, description, template) {
  const mine = await api('GET', `/projects?member=${me}`)
  if (mine.some((p) => p.name === name)) return console.log(`${name}: already there, left alone`)
  const templates = await api('GET', '/project-templates')
  const { id } = await api('POST', '/projects', {
    name,
    description,
    is_private: true,
    creation_template: templates.find((t) => t.slug === template).id
  })
  return api('GET', `/projects/${id}`)
}

async function acme() {
  let p = await createProject('ACME', 'Web shop rebuild, run in two-week sprints.', 'scrum')
  if (!p) return
  await api('PATCH', `/projects/${p.id}`, { is_issues_activated: true, is_epics_activated: true })
  p = await api('GET', `/projects/${p.id}`)

  const epics = {}
  for (const [subject, color] of [['Launch the new shop', '#0F766E'], ['Payments', '#B45309']]) {
    epics[subject] = await api('POST', '/epics', {
      project: p.id,
      subject,
      color,
      assigned_to: me,
      status: byName(p.epic_statuses, 'In progress'),
      description: `Everything needed for: ${subject.toLowerCase()}.`
    })
  }

  const sprints = []
  for (const [name, from, to] of [
    ['Sprint 1', -24, -10],
    ['Sprint 2', -5, 9],
    ['Sprint 3', 10, 24]
  ]) {
    sprints.push(
      await api('POST', '/milestones', {
        project: p.id,
        name,
        estimated_start: day(from),
        estimated_finish: day(to)
      })
    )
  }

  // [subject, status, sprint index or null for the backlog, mine?, tags, tasks: [subject, status]]
  const stories = [
    ['Set up the storefront repository', 'Done', 0, true, ['infra'], [['Add CI pipeline', 'Closed'], ['Configure linting', 'Closed']]],
    ['Product catalogue listing', 'Done', 0, false, ['frontend'], [['Grid layout', 'Closed'], ['Lazy-load images', 'Closed']]],
    ['Checkout with saved cards', 'In progress', 1, true, ['backend', 'payments'], [['Tokenise cards with the provider', 'Closed'], ['Save card on first purchase', 'In progress'], ['Show saved cards at checkout', 'New']]],
    ['Order confirmation email', 'Ready for test', 1, true, ['backend'], [['Template', 'Closed'], ['Send after payment succeeds', 'Ready for test']]],
    ['Search with typo tolerance', 'Ready', 1, false, ['search'], [['Index products', 'New'], ['Add fuzzy matching', 'New']]],
    ['Keyboard navigation in the mega menu', 'New', 1, true, ['a11y', 'frontend'], [['Audit current behaviour', 'New']]],
    ['Discount codes', 'New', 2, false, ['payments'], []],
    ['Guest checkout', 'New', 2, true, ['frontend'], []],
    ['Wish lists', 'New', null, false, [], []],
    ['Multi-currency prices', 'New', null, true, ['payments'], []],
    ['Export orders as CSV', 'New', null, false, ['backend'], []]
  ]
  for (const [subject, status, sprint, mine, tags, tasks] of stories) {
    const story = await api('POST', '/userstories', {
      project: p.id,
      subject,
      status: byName(p.us_statuses, status),
      milestone: sprint === null ? null : sprints[sprint].id,
      assigned_to: mine ? me : null,
      tags,
      description: `As a shopper I want **${subject.toLowerCase()}**.\n\n## Acceptance criteria\n\n- Works on mobile and desktop\n- Covered by automated tests\n- Documented in the changelog`
    })
    const epic = epics[tags.includes('payments') ? 'Payments' : 'Launch the new shop']
    await api('POST', `/epics/${epic.id}/related_userstories`, { epic: epic.id, user_story: story.id })
    for (const [title, taskStatus] of tasks) {
      await api('POST', '/tasks', {
        project: p.id,
        user_story: story.id,
        milestone: sprints[sprint].id,
        subject: title,
        status: byName(p.task_statuses, taskStatus),
        assigned_to: mine ? me : null
      })
    }
  }
  // A sprint task that belongs to no story, which Taiga's taskboard shows on its own row.
  await api('POST', '/tasks', {
    project: p.id,
    milestone: sprints[1].id,
    subject: 'Rotate the staging certificates',
    status: byName(p.task_statuses, 'New'),
    assigned_to: me
  })
  for (const [subject, priority, sprint] of [
    ['Cart total rounds the wrong way', 'High', 1],
    ['Broken image on the 404 page', 'Low', null],
    ['Session expires during payment', 'Normal', null]
  ]) {
    await api('POST', '/issues', {
      project: p.id,
      subject,
      priority: byName(p.priorities, priority),
      status: byName(p.issue_statuses, 'New'),
      milestone: sprint === null ? null : sprints[sprint].id,
      assigned_to: sprint === null ? null : me,
      description: 'Steps to reproduce are in the QA channel.'
    })
  }
  await api('PATCH', `/milestones/${sprints[0].id}`, { closed: true })
  console.log(`ACME: ${stories.length} stories, 2 epics, 3 sprints, 3 issues`)
}

async function demo() {
  let p = await createProject('DEMO', 'Mobile app support, run as a Kanban flow.', 'kanban')
  if (!p) return
  const lanes = {}
  for (const name of ['iOS', 'Android']) {
    lanes[name] = (await api('POST', '/swimlanes', { project: p.id, name })).id
  }
  // With swimlanes, the WIP limit belongs to each lane's status. iOS will be over its limit.
  for (const lane of await api('GET', `/swimlanes?project=${p.id}`)) {
    const status = lane.statuses.find((s) => s.name === 'In progress')
    await api('PATCH', `/swimlane-userstory-statuses/${status.swimlane_userstory_status_id}`, {
      wip_limit: lane.name === 'iOS' ? 1 : 2
    })
  }

  const stories = [
    ['Crash when opening a push notification', 'In progress', 'iOS', true, ['crash']],
    ['Dark mode', 'In progress', 'Android', true, ['design']],
    ['Upgrade to the latest SDK', 'In progress', 'Android', false, ['chore']],
    ['Biometric login', 'In progress', 'iOS', false, ['security']],
    ['Offline reading list', 'Ready', 'iOS', false, []],
    ['Reduce cold start below 1.5 s', 'Ready', 'Android', true, ['performance']],
    ['Share sheet extension', 'Ready', 'iOS', true, []],
    ['Accessibility labels on the tab bar', 'Ready for test', 'iOS', true, ['a11y']],
    ['Localise dates and numbers', 'Ready for test', 'Android', false, ['i18n']],
    ['Home screen widget', 'New', 'Android', false, []],
    ['Tablet layout', 'New', 'iOS', false, ['design']],
    ['Deep links from email', 'New', 'Android', true, []],
    ['In-app review prompt', 'Done', 'iOS', false, []],
    ['Migrate analytics', 'Done', 'Android', true, ['chore']]
  ]
  for (const [i, [subject, status, lane, mine, tags]] of stories.entries()) {
    await api('POST', '/userstories', {
      project: p.id,
      subject,
      status: byName(p.us_statuses, status),
      swimlane: lanes[lane],
      assigned_to: mine ? me : null,
      kanban_order: i + 1,
      tags,
      description: `Reported by support. **${subject}** on ${lane}.\n\n- [ ] Reproduce\n- [ ] Fix\n- [ ] Verify on a device`
    })
  }
  console.log(`DEMO: ${stories.length} stories, 2 swimlanes`)
}

await Promise.all([acme(), demo()])
