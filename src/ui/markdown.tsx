// Markdown to elements. It never builds HTML from text, so nothing people write in Taiga can run here.
import type { ComponentChildren } from 'preact'
import { linesOf } from '../checklist'

export type OnCheck = (line: number, raw: string, checked: boolean) => void
type Props = { text: string; from?: number; to?: number; onCheck?: OnCheck }

const ITEM = /^(\s*)([-*+]|\d+[.)])\s+(.*)$/
const BOX = /^\[([ xX])\]\s+(.*)$/
const FENCE = /^\s*(```|~~~)/
const HEADING = /^\s{0,3}(#{1,6})\s+(.+?)\s*#*\s*$/
const RULE = /^\s{0,3}([-*_])(\s*\1){2,}\s*$/
const TABLE_RULE = /^\s*\|?\s*:?-+:?\s*(\|\s*:?-+:?\s*)*\|?\s*$/

const safeUrl = (url: string): string | null => (/^(https?:\/\/|mailto:)/i.test(url) ? url : null)

const INLINE =
  /(`+)(.+?)\1|!\[([^\]]*)\]\(([^)\s]+)[^)]*\)|\[([^\]]+)\]\(([^)\s]+)[^)]*\)|(\*\*|__)(?=\S)(.+?)\7|~~(.+?)~~|(?<![\w*])\*(?=\S)([^*]+?)\*(?!\w)|(?<!\w)_(?=\S)([^_]+?)_(?!\w)|<?(https?:\/\/[^\s<>]*[^\s<>.,;:!?)\]'"])>?/g

function anchor(url: string, label: ComponentChildren) {
  const href = safeUrl(url)
  return href ? <a href={href} target="_blank" rel="noreferrer">{label}</a> : label
}

export function inline(text: string): ComponentChildren[] {
  const out: ComponentChildren[] = []
  let last = 0
  for (const m of text.matchAll(INLINE)) {
    if (m.index > last) out.push(text.slice(last, m.index))
    last = m.index + m[0].length
    if (m[2] !== undefined) out.push(<code>{m[2]}</code>)
    // The panel has no network access, so a picture is a link to it.
    else if (m[4] !== undefined) out.push(anchor(m[4], `🖼 ${m[3] || 'image'}`))
    else if (m[6] !== undefined) out.push(anchor(m[6], inline(m[5])))
    else if (m[8] !== undefined) out.push(<strong>{inline(m[8])}</strong>)
    else if (m[9] !== undefined) out.push(<del>{inline(m[9])}</del>)
    else if (m[10] !== undefined || m[11] !== undefined) out.push(<em>{inline(m[10] ?? m[11])}</em>)
    else out.push(anchor(m[12], m[12].replace(/^https?:\/\//, '')))
  }
  if (last < text.length) out.push(text.slice(last))
  return out
}

/** Lines `from` to `to` of `text`. Line numbers stay those of the whole text, which a tick needs. */
export function Markdown({ text, from = 0, to = Infinity, onCheck }: Props) {
  const all = linesOf(text)
  const end = Math.min(to, all.length)
  const blocks: ComponentChildren[] = []
  let i = from
  while (i < end) {
    const line = all[i]
    if (!line.trim()) {
      i++
    } else if (FENCE.test(line)) {
      const start = ++i
      while (i < end && !FENCE.test(all[i])) i++
      blocks.push(<pre><code>{all.slice(start, i++).join('\n')}</code></pre>)
    } else if (HEADING.test(line)) {
      const [, , title] = HEADING.exec(line) as RegExpExecArray
      blocks.push(<h4>{inline(title)}</h4>)
      i++
    } else if (RULE.test(line)) {
      blocks.push(<hr />)
      i++
    } else if (/^\s*>/.test(line)) {
      const start = i
      while (i < end && /^\s*>/.test(all[i])) i++
      blocks.push(<blockquote><Markdown text={all.slice(start, i).map((l) => l.replace(/^\s*>\s?/, '')).join('\n')} /></blockquote>)
    } else if (line.includes('|') && i + 1 < end && TABLE_RULE.test(all[i + 1]) && all[i + 1].includes('-')) {
      const row = (l: string) => l.trim().replace(/^\||\|$/g, '').split('|').map((c) => c.trim())
      const head = row(line)
      const body: string[][] = []
      for (i += 2; i < end && all[i].includes('|'); i++) body.push(row(all[i]))
      blocks.push(
        <div class="table"><table>
          <thead><tr>{head.map((c) => <th>{inline(c)}</th>)}</tr></thead>
          <tbody>{body.map((r) => <tr>{r.map((c) => <td>{inline(c)}</td>)}</tr>)}</tbody>
        </table></div>
      )
    } else if (ITEM.test(line)) {
      const rows: ComponentChildren[] = []
      for (; i < end; i++) {
        const item = ITEM.exec(all[i])
        if (!item) {
          // An indented line goes on with the item above it; anything else ends the list.
          if (!all[i].trim() || !/^\s{2,}/.test(all[i]) || FENCE.test(all[i])) break
          rows.push(<li class="more">{inline(all[i].trim())}</li>)
          continue
        }
        const depth = Math.min(4, Math.floor(item[1].replace(/\t/g, '  ').length / 2))
        const box = BOX.exec(item[3])
        const [at, raw] = [i, all[i]]
        rows.push(
          box ? (
            <li class="check" style={{ marginInlineStart: `${depth * 18}px` }}>
              <label>
                <input type="checkbox" checked={box[1] !== ' '} disabled={!onCheck} onChange={(e) => onCheck?.(at, raw, e.currentTarget.checked)} />
                <span>{inline(box[2])}</span>
              </label>
            </li>
          ) : (
            <li style={{ marginInlineStart: `${depth * 18}px` }}>
              <span class="mark">{/\d/.test(item[2]) ? item[2] : '•'}</span>
              <span>{inline(item[3])}</span>
            </li>
          )
        )
      }
      blocks.push(<ul>{rows}</ul>)
    } else {
      const start = i++
      while (i < end && all[i].trim() && !FENCE.test(all[i]) && !HEADING.test(all[i]) && !ITEM.test(all[i]) && !/^\s*>/.test(all[i])) i++
      blocks.push(<p>{all.slice(start, i).flatMap((l, n) => (n > 0 ? [<br />, ...inline(l)] : inline(l)))}</p>)
    }
  }
  return <div class="md">{blocks}</div>
}
