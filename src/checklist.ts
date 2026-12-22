// Checkboxes in a description. Taiga stores Markdown and has no checklist of its own, so a tick is an
// edit of one line of the text.

export type Segment =
  | { kind: 'text'; text: string }
  /** `raw` is the whole line, so the worker can find it again after someone edited the text above it. */
  | { kind: 'check'; line: number; raw: string; label: string; checked: boolean; depth: number }

const BOX = /^(\s*)(?:[-*+]|\d+[.)])\s+\[([ xX])\]\s+(.*\S)\s*$/
const BULLET = /^(\s*(?:[-*+]|\d+[.)])\s+)(?!\[[ xX]\]\s)(?=\S)/
const FENCE = /^\s*(```|~~~)/

export const linesOf = (text: string): string[] => text.split(/\r?\n/)

/** Lines `from` (inclusive) to `to` (exclusive), as Markdown runs and checkboxes. Code blocks stay text. */
export function segments(description: string, from = 0, to = Infinity): Segment[] {
  const found: Segment[] = []
  let text: string[] = []
  let fenced = false
  const flush = () => {
    const joined = text.join('\n').replace(/^\s*\n/, '').trimEnd()
    if (joined) found.push({ kind: 'text', text: joined })
    text = []
  }
  for (const [line, raw] of linesOf(description).entries()) {
    if (FENCE.test(raw)) fenced = !fenced
    if (line < from || line >= to) continue
    const box = fenced ? null : BOX.exec(raw)
    if (!box) {
      text.push(raw)
      continue
    }
    flush()
    found.push({ kind: 'check', line, raw, label: plain(box[3]), checked: box[2] !== ' ', depth: Math.min(3, Math.floor(box[1].replace(/\t/g, '  ').length / 2)) })
  }
  flush()
  return found
}

/** A checkbox label is plain text in Orca, so Markdown marks would show as typed. */
const plain = (markdown: string): string =>
  markdown
    .replace(/\[([^\]]+)\]\([^)]*\)/g, '$1')
    .replace(/(\*\*|__|`)(.+?)\1/g, '$2')
    .slice(0, 900)

/** The description with one box changed, or null when that line is gone or no longer unique. */
export function toggle(description: string, line: number, raw: string, checked: boolean): string | null {
  // Splitting on \n alone keeps Windows line endings as they were.
  const lines = description.split('\n')
  const same = (text: string | undefined) => text?.replace(/\r$/, '') === raw
  let at = same(lines[line]) ? line : -1
  if (at < 0) {
    const matches = lines.flatMap((text, i) => (same(text) ? [i] : []))
    if (matches.length !== 1) return null
    at = matches[0]
  }
  if (!BOX.test(raw)) return null
  lines[at] = lines[at].replace(/\[[ xX]\]/, checked ? '[x]' : '[ ]')
  return lines.join('\n')
}

/** Turns the plain bullets of a section into checkboxes. */
export function addBoxes(description: string, from: number, to: number): string {
  let fenced = false
  return description
    .split('\n')
    .map((text, i) => {
      if (FENCE.test(text)) fenced = !fenced
      return fenced || i < from || i >= to ? text : text.replace(BULLET, '$1[ ] ')
    })
    .join('\n')
}
