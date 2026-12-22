// Small shared state: atoms, saved ones included, and a redraw when any of them changes.
// The panel is small enough to redraw whole; Preact then touches only what differs.
import type {} from 'orca/frame'

export type Atom<T> = { value: T; key?: string }

const saved: Atom<unknown>[] = []
const listeners = new Set<() => void>()
let queued = false

export const plugin = () => orca.plugin

function changed(): void {
  if (queued) return
  queued = true
  // One redraw for all changes of a turn.
  queueMicrotask(() => {
    queued = false
    for (const listener of listeners) listener()
  })
}

export function atom<T>(initial: T): Atom<T>
export function atom<T>(key: string, initial: T, options: { persist: 'plugin' }): Atom<T>
export function atom<T>(first: T | string, initial?: T, options?: { persist: 'plugin' }): Atom<T> {
  if (!options) return { value: first as T }
  const made: Atom<T> = { value: initial as T, key: `ui:${first as string}` }
  saved.push(made as Atom<unknown>)
  return made
}

export const read = <T>(from: Atom<T>): T => from.value

export function set<T>(target: Atom<T>, value: T): void {
  if (Object.is(target.value, value)) return
  target.value = value
  if (target.key) void orca.storage.set(target.key, value as never).catch(() => {})
  changed()
}

export const update = <T>(target: Atom<T>, change: (previous: T) => T): void => set(target, change(target.value))

export function onChange(listener: () => void): void {
  listeners.add(listener)
}

/** Reads the saved atoms once, before the first draw. */
export async function loadSaved(): Promise<void> {
  await Promise.all(
    saved.map(async (one) => {
      const value = await orca.storage.get(one.key as string).catch(() => null)
      if (value !== null && value !== undefined) one.value = value
    })
  )
}
