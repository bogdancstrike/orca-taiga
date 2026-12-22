// What the plugin remembers about an agent it started, and what a finished run means. No I/O.
import type { ItemKey, Run, RunState } from './protocol'

/** The agent writes this when it is done. The folder ignores itself, so Git never sees it. */
export const REPORT_DIR = '.orca-taiga'
export const REPORT_FILE = 'report.md'
const REPORT_MAX = 8000

/** Stored per workspace: one item can be started more than once. */
export type SavedRun = Run & {
  key: ItemKey
  /** The server and account it was started with; nobody else may report on it. */
  api: string
  userId: number
  ref: number
  subject: string
  itemUrl: string
  path: string
  local: boolean
  baseBranch: string
  startSha: string | null
  deliveredSha: string | null
  draft: boolean
  finishStatus: number | null
  startedAt: number
}

export type AgentEvent = {
  workspaceId: string | null
  workspaceListId?: string
  state: 'working' | 'blocked' | 'waiting' | 'done'
  mainAgent?: { state: 'working' | 'blocked' | 'waiting' | 'done'; outcome?: string }
}

/** `finished`: it ended its turn by itself. `stopped`: it was cancelled or failed. */
export function readEvent(event: AgentEvent): 'working' | 'waiting' | 'finished' | 'stopped' {
  const state = event.mainAgent?.state ?? event.state
  if (state === 'working') return 'working'
  if (state !== 'done') return 'waiting'
  const outcome = event.mainAgent?.outcome
  return outcome === undefined || outcome === 'success' || outcome === 'unconfirmed' ? 'finished' : 'stopped'
}

export const publicRun = ({ type, id, workspaceId, workspaceName, state, message, prUrl, agent, deliver, updatedAt }: SavedRun): Run => ({
  type, id, workspaceId, workspaceName, state, message, prUrl, agent, deliver, updatedAt
})

export type Report = { title: string; summary: string }

/** First line: the pull request title. The rest: the summary. */
export function parseReport(text: string, fallbackTitle: string): Report | null {
  const lines = text.trim().split(/\r?\n/)
  const title = lines[0].replace(/^#+\s*/, '').replace(/^(?:title|pr title)\s*:\s*/i, '').replace(/^\*\*(.+)\*\*$/, '$1').trim()
  if (!title) return null
  const body = lines.slice(1).join('\n').trim()
  const long = title.length > 120
  const summary = long ? `${title}\n\n${body}`.trim() : body
  return { title: long ? fallbackTitle : title, summary: summary.length > REPORT_MAX ? `${summary.slice(0, REPORT_MAX).trimEnd()}\n\n[shortened]` : summary }
}

export const pullRequestBody = (report: Report, run: Pick<SavedRun, 'ref' | 'subject' | 'itemUrl'>): string =>
  `${report.summary ? `${report.summary}\n\n---\n` : ''}Taiga: [#${run.ref} ${run.subject.replace(/[[\]]/g, '')}](${run.itemUrl})`

/** The first line is a link the plugin reads back, see links.ts. */
export function deliveryComment(report: Report, prUrl: string | null, branch: string | null): string {
  const link = prUrl ? `**Pull request:** ${prUrl}\n\n` : branch ? `**Branch:** \`${branch}\`\n\n` : ''
  return `${link}**${report.title}**${report.summary ? `\n\n${report.summary}` : ''}`
}

/** What the panel and a notification call each state. */
export const RUN_LABEL: Record<RunState, string> = {
  working: 'Agent working',
  waiting: 'Agent needs you',
  stopped: 'Agent stopped',
  delivering: 'Delivering',
  delivered: 'Delivered',
  failed: 'Delivery failed'
}
