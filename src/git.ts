// Git and the GitHub CLI, always as argument arrays: no text from Taiga or an agent reaches a shell.
import { execFile } from 'node:child_process'
import { isPrUrl } from './links'

const LOCAL_MS = 20_000
/** Pushing runs the repository's own pre-push hooks. */
const PUSH_MS = 600_000

export function run(file: string, args: string[], cwd: string, { timeout = LOCAL_MS, input }: { timeout?: number; input?: string } = {}): Promise<string> {
  return new Promise((resolve, reject) => {
    const env = { ...process.env, GIT_TERMINAL_PROMPT: '0', GH_PROMPT_DISABLED: '1' }
    const child = execFile(file, args, { cwd, timeout, env, maxBuffer: 8 * 1024 * 1024 }, (error, stdout, stderr) => {
      if (!error) return resolve(stdout.trim())
      if ((error as NodeJS.ErrnoException).code === 'ENOENT') return reject(new Error(`${file} was not found on this computer`))
      if (error.killed) return reject(new Error(`${file} ${args[0]} took too long`))
      reject(new Error(lastLines(stderr) || error.message.split('\n')[0]))
    })
    child.stdin?.on('error', () => {})
    child.stdin?.end(input ?? '')
  })
}

/** The end of an error output says what went wrong; a password in a remote address must not travel along. */
const lastLines = (text: string): string =>
  text.trim().split('\n').slice(-4).join(' ').replace(/(https?:\/\/)[^\s/@]+@/g, '$1').slice(0, 400)

const git = (cwd: string, ...args: string[]) => run('git', args, cwd)

export type WorkState = { branch: string; head: string; commits: number; dirty: number; remote: string | null }

export const headOf = (cwd: string): Promise<string> => git(cwd, 'rev-parse', 'HEAD')

export async function inspect(cwd: string, startSha: string | null): Promise<WorkState> {
  const [branch, head, status, remotes] = await Promise.all([
    git(cwd, 'symbolic-ref', '--short', 'HEAD').catch(() => {
      throw new Error('the worktree is not on a branch')
    }),
    headOf(cwd),
    git(cwd, 'status', '--porcelain'),
    git(cwd, 'remote')
  ])
  const names = remotes.split('\n').filter(Boolean)
  const commits = startSha ? Number(await git(cwd, 'rev-list', '--count', `${startSha}..HEAD`)) : 0
  return { branch, head, commits, dirty: status ? status.split('\n').length : 0, remote: names.includes('origin') ? 'origin' : (names[0] ?? null) }
}

export const commitList = (cwd: string, startSha: string): Promise<string> => git(cwd, 'log', '--reverse', '--max-count=50', '--format=- %s', `${startSha}..HEAD`)

/** The branches a pull request would merge into. Those are never pushed to. */
export async function protectedBranches(cwd: string, remote: string, base: string): Promise<Set<string>> {
  const head = await git(cwd, 'symbolic-ref', '--short', `refs/remotes/${remote}/HEAD`).catch(() => '')
  return new Set(['main', 'master', base, head.replace(`${remote}/`, '')].filter(Boolean))
}

/** Never forced: a rejected push is reported. */
export const push = (cwd: string, remote: string, branch: string): Promise<string> =>
  run('git', ['push', '--set-upstream', remote, `HEAD:refs/heads/${branch}`], cwd, { timeout: PUSH_MS })

/** `origin/main` -> `main`, when the start form was given a remote branch. */
export const baseName = (base: string, remote: string): string =>
  base.trim().replace(/^refs\/(heads|remotes)\//, '').replace(new RegExp(`^${remote.replace(/[^\w-]/g, '\\$&')}/`), '')

export async function findPullRequest(cwd: string, branch: string, state: 'open' | 'all'): Promise<string | null> {
  const out = await run('gh', ['pr', 'list', '--head', branch, '--state', state, '--limit', '1', '--json', 'url'], cwd, { timeout: 30_000 })
  const url = JSON.parse(out || '[]')[0]?.url
  return typeof url === 'string' && isPrUrl(url) ? url : null
}

export async function createPullRequest(cwd: string, pr: { branch: string; base: string; title: string; body: string; draft: boolean }): Promise<string> {
  const args = ['pr', 'create', '--head', pr.branch, '--title', pr.title, '--body-file', '-']
  if (pr.base) args.push('--base', pr.base)
  if (pr.draft) args.push('--draft')
  const out = await run('gh', args, cwd, { timeout: 60_000, input: pr.body })
  const url = out.split(/\s+/).reverse().find(isPrUrl)
  if (!url) throw new Error('GitHub did not return the address of the pull request')
  return url
}
