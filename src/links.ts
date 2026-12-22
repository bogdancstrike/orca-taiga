// Branch and pull request links. Taiga has no field for them on stories and tasks, so a link is a
// comment in a fixed form: teammates read it in Taiga, and the plugin reads it back.
import type { Comment, ItemLink } from './protocol'

const LINE = /^\*\*(Branch|Pull request):\*\* (?:`([^`\n]+)`|<?(https?:\/\/[^\s>]+)>?)\s*$/gm

export function isPrUrl(value: string): boolean {
  try {
    const url = new URL(value)
    return (url.protocol === 'https:' || url.protocol === 'http:') && url.pathname.length > 1 && !/\s/.test(value)
  } catch {
    return false
  }
}

/** Git forbids whitespace and these characters in a branch name; a backtick would break the format. */
export const isBranchName = (value: string): boolean =>
  value.length > 0 && value.length <= 250 && !/[\s~^:?*[\]\\`\x00-\x1f\x7f]/.test(value) && !value.startsWith('-')

export const linkComment = ({ kind, value }: ItemLink): string =>
  kind === 'branch' ? `**Branch:** \`${value}\`` : `**Pull request:** ${value}`

/** The links in an item's comments, oldest first, without repeats. */
export function readLinks(comments: readonly Comment[]): ItemLink[] {
  const found = new Map<string, ItemLink>()
  for (const comment of [...comments].sort((a, b) => a.at - b.at)) {
    for (const [, label, branch, url] of comment.text.matchAll(LINE)) {
      const link: ItemLink | null =
        label === 'Branch' && branch ? { kind: 'branch', value: branch } : label === 'Pull request' && url ? { kind: 'pr', value: url } : null
      if (link) found.set(`${link.kind} ${link.value}`, link)
    }
  }
  return [...found.values()]
}

/** A comment that only records links; shown under Links instead of Comments. */
export const isLinkComment = (text: string): boolean => text.trim() !== '' && text.replace(LINE, '').trim() === ''
