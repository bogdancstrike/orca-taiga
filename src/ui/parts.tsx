// Small pieces every screen uses.
import type { ComponentChildren } from 'preact'
import type { Item, Member, Project, Run, Status } from '../protocol'
import { RUN_LABEL } from '../runs'

const PATHS = {
  back: 'M19 12H5m6 7-7-7 7-7',
  refresh: 'M3 12a9 9 0 0 1 15.5-6.3L21 8m0-5v5h-5M21 12a9 9 0 0 1-15.5 6.3L3 16m0 5v-5h5',
  external: 'M14 4h6v6m0-6-9 9M18 14v5a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V7a1 1 0 0 1 1-1h5',
  edit: 'M4 20h4L19 9l-4-4L4 16zM13 7l4 4',
  check: 'm5 12.5 4.5 4.5L19 7',
  plus: 'M12 5v14M5 12h14',
  close: 'M6 6l12 12M18 6 6 18',
  branch: 'M6 4v11m0 0a3 3 0 1 0 0 5 3 3 0 0 0 0-5zM18 9a3 3 0 1 0 0-6 3 3 0 0 0 0 6zm0 0c0 5-7 4-11.5 7',
  play: 'M7 5v14l11-7z',
  folder: 'M3 7a1 1 0 0 1 1-1h5l2 2h9a1 1 0 0 1 1 1v9a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1z',
  trash: 'M5 7h14M10 7V4h4v3m-7 0 1 13h8l1-13',
  search: 'M11 18a7 7 0 1 0 0-14 7 7 0 0 0 0 14zm5-2 4.5 4.5',
  comment: 'M4 5h16v11H10l-5 4v-4H4z',
  calendar: 'M4 6h16v14H4zM4 10h16M8 3v4m8-4v4',
  clip: 'm20 11-8.5 8.5a5 5 0 0 1-7-7L13 4a3.3 3.3 0 0 1 4.7 4.7l-8.5 8.5a1.7 1.7 0 0 1-2.4-2.4L14.500 7',
  story: 'M5 4h12a2 2 0 0 1 2 2v14H7a2 2 0 0 1-2-2zM5 18a2 2 0 0 1 2-2h12',
  task: 'M5 4h14v16H5zM8.500 12l2.500 2.500 4.500-5',
  issue: 'M8 9a4 4 0 0 1 8 0v6a4 4 0 0 1-8 0zm0 3H4m16 0h-4M9 6 7 3m8 3 2-3M8.500 17 5 20m10.500-3 3.500 3',
  epic: 'M13 3 5 14h6l-1 7 8-11h-6z',
  rocket: 'M5 19c0-3 1-4 3-4l1 1c0 2-1 3-4 3zm4-4C9 9 13 4 20 4c0 7-5 11-11 11zm6-7h.01',
  alert: 'M12 4 2.500 20h19zM12 10v4m0 3v.01',
  user: 'M12 12a4 4 0 1 0 0-8 4 4 0 0 0 0 8zm-8 8c1-4 4-5 8-5s7 1 8 5',
  logout: 'M10 4H5v16h5M15 8l4 4-4 4m4-4H9',
  board: 'M4 4h4v16H4zM10 4h4v10h-4zM16 4h4v13h-4z',
  rows: 'M4 5h16v4H4zM4 11h16v4H4zM4 17h16v3H4z'
} as const
export type IconName = keyof typeof PATHS

export const Icon = ({ name, size = 16 }: { name: IconName; size?: number }) => (
  <svg class="icon" width={size} height={size} viewBox="0 0 24 24" aria-hidden="true">
    <path d={PATHS[name]} />
  </svg>
)

type ButtonProps = {
  icon?: IconName
  kind?: 'primary' | 'plain' | 'ghost' | 'danger'
  title?: string
  disabled?: boolean
  onPress: () => unknown
  children?: ComponentChildren
}
/** Without children it is an icon button, and `title` is its name. */
export const Button = ({ icon, kind = 'plain', title, disabled, onPress, children }: ButtonProps) => (
  <button type="button" class={`button ${kind} ${children ? '' : 'square'}`} title={title} aria-label={children ? undefined : title} disabled={disabled} onClick={() => void onPress()}>
    {icon && <Icon name={icon} />}
    {children && <span>{children}</span>}
  </button>
)

const initials = (name: string): string => {
  const words = name.trim().split(/\s+/)
  return ((words[0]?.[0] ?? '?') + (words.length > 1 ? (words.at(-1)?.[0] ?? '') : '')).toUpperCase()
}

/** Dark or light letters, whichever reads better on the member's colour. */
function inkOn(hex: string): string {
  const full = hex.length === 4 ? hex.replace(/[0-9a-f]/gi, '$&$&') : hex
  const [r, g, b] = [1, 3, 5].map((i) => parseInt(full.slice(i, i + 2), 16))
  return r * 0.299 + g * 0.587 + b * 0.114 > 140 ? '#14181c' : '#ffffff'
}

export function Avatar({ name, color, size = 20 }: { name: string | null; color?: string; size?: number }) {
  if (!name) {
    return (
      <span class="avatar nobody" style={{ width: size, height: size }} title="Unassigned" role="img" aria-label="Unassigned">
        <Icon name="user" size={size * 0.65} />
      </span>
    )
  }
  const back = color ?? '#6b7280'
  return (
    <span class="avatar" style={{ width: size, height: size, fontSize: size * 0.42, background: back, color: inkOn(back) }} title={name} role="img" aria-label={name}>
      {initials(name)}
    </span>
  )
}

export function Assignees({ item, project, size = 20 }: { item: Item; project: Project; size?: number }) {
  if (item.assignees.length === 0) return <Avatar name={null} size={size} />
  const people = item.assignees.map((id, i) => project.members.find((m) => m.id === id) ?? ({ id, name: (i === 0 && item.assigneeName) || `User ${id}`, color: '#6b7280', username: '' } satisfies Member))
  return (
    <span class="avatars">
      {people.slice(0, 3).map((p) => <Avatar key={p.id} name={p.name} color={p.color} size={size} />)}
      {people.length > 3 && <span class="quiet small">+{people.length - 3}</span>}
    </span>
  )
}

export const Dot = ({ color }: { color: string }) => <span class="dot" style={{ background: color }} />

export type Option = { value: string; label: string }
type PickProps = { label: string; value: string; options: Option[]; onPick: (value: string) => void; disabled?: boolean; children?: ComponentChildren; bare?: boolean }
/** The system's own menu, so keyboard and screen readers work; `children` go in front of the value. */
export const Pick = ({ label, value, options, onPick, disabled, children, bare }: PickProps) => (
  <span class={`pick ${bare ? 'bare' : ''} ${disabled ? 'off' : ''}`}>
    {children}
    <select aria-label={label} title={label} value={value} disabled={disabled} onChange={(e) => onPick(e.currentTarget.value)}>
      {options.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
    </select>
  </span>
)

export const Toggle = ({ label, checked, onChange }: { label: string; checked: boolean; onChange: (checked: boolean) => void }) => (
  <label class="toggle">
    <input type="checkbox" role="switch" checked={checked} onChange={(e) => onChange(e.currentTarget.checked)} />
    <span>{label}</span>
  </label>
)

export const Field = ({ label, children }: { label: string; children: ComponentChildren }) => (
  <label class="field">
    <span>{label}</span>
    {children}
  </label>
)

export const StatusChip = ({ status }: { status: Status | undefined }) => (status ? <span class="chip"><Dot color={status.color} />{status.name}</span> : null)

export const RunChip = ({ run }: { run: Run }) => (
  <span class={`chip run ${run.state}`} title={run.message ?? undefined}>
    {run.state === 'working' || run.state === 'delivering' ? <span class="pulse" /> : <Icon name="rocket" size={12} />}
    {run.state === 'delivered' && run.prUrl ? 'PR open' : RUN_LABEL[run.state]}
  </span>
)

export const Empty = ({ icon, title, children }: { icon: IconName; title: string; children?: ComponentChildren }) => (
  <div class="empty">
    <Icon name={icon} size={28} />
    <strong>{title}</strong>
    {children && <p>{children}</p>}
  </div>
)

export const Loading = ({ label, rows = 5 }: { label: string; rows?: number }) => (
  <div class="loading" role="status" aria-label={label}>
    {Array.from({ length: rows }, (_, i) => <span key={i} style={{ width: `${92 - ((i * 17) % 40)}%` }} />)}
  </div>
)

/** `2026-12-22` as a local day, so it never shifts by one. */
export const day = (iso: string): string => new Date(`${iso}T00:00:00`).toLocaleDateString(undefined, { day: 'numeric', month: 'short' })

export function ago(at: number): string {
  const seconds = Math.round((at - Date.now()) / 1000)
  const units: [Intl.RelativeTimeFormatUnit, number][] = [['year', 31_536_000], ['month', 2_592_000], ['week', 604_800], ['day', 86_400], ['hour', 3600], ['minute', 60]]
  const [unit, size] = units.find(([, s]) => Math.abs(seconds) >= s) ?? ['second', 1]
  return unit === 'second' ? 'just now' : new Intl.RelativeTimeFormat(undefined, { numeric: 'auto' }).format(Math.round(seconds / size), unit)
}

export const Ago = ({ at }: { at: number }) => <time dateTime={new Date(at).toISOString()} title={new Date(at).toLocaleString()}>{ago(at)}</time>

export const TYPE_ICON: Record<Item['type'], IconName> = { epic: 'epic', userstory: 'story', task: 'task', issue: 'issue' }
