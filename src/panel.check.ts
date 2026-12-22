// Screens for `orca plugin check` and `orca plugin shot . --scenario <name>`.
import { defineCheck } from 'orca/testing'
import { fakeWorker } from './fixtures'

export default defineCheck({
  login: {},
  sprint: { requests: fakeWorker(), persisted: { plugin: { projectId: 1, view: 'sprint' } } },
  kanban: { requests: fakeWorker(), persisted: { plugin: { projectId: 2, view: 'kanban' } } },
  list: { requests: fakeWorker(), persisted: { plugin: { projectId: 2, view: 'kanban', layout: 'list' } } },
  issues: { requests: fakeWorker(), persisted: { plugin: { projectId: 1, view: 'issues' } } },
  empty: { requests: fakeWorker({ 'projects.list': () => [] }) }
})
