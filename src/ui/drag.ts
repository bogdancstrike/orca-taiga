// Dragging cards with a mouse, pen or finger. The board marks its cells with `data-cell` and its
// cards with `data-card`; this file finds where the card would land and reports the drop.
import type { Place } from '../board'

export type Drop = { cell: string; place: Place }

const START_PX = 5
const HOLD_MS = 250
const EDGE_PX = 48

/** Pointer-down handler for a card. `onDrop` runs only when the card landed in some cell. */
export function startDrag(down: PointerEvent, id: number, onDrop: (drop: Drop) => void): void {
  const card = down.currentTarget as HTMLElement
  const board = card.closest<HTMLElement>('[data-board]')
  if (down.button !== 0 || !board || (down.target as Element).closest('button, select, input, a')) return

  let ghost: HTMLElement | null = null
  let line: HTMLElement | null = null
  let drop: Drop | null = null
  let frame = 0
  let point = { x: down.clientX, y: down.clientY }
  const box = card.getBoundingClientRect()
  const grip = { x: down.clientX - box.left, y: down.clientY - box.top }
  // A finger that moves at once is scrolling; one that rests is picking the card up.
  const hold = down.pointerType === 'touch' ? setTimeout(lift, HOLD_MS) : null

  function lift(): void {
    if (ghost) return
    ghost = card.cloneNode(true) as HTMLElement
    ghost.className += ' drag-ghost'
    ghost.style.width = `${box.width}px`
    line = document.createElement('div')
    line.className = 'dropline'
    document.body.append(ghost)
    card.classList.add('lifted')
    document.documentElement.classList.add('dragging')
    window.getSelection()?.removeAllRanges()
    tick()
  }

  function locate(): void {
    const cell = document.elementFromPoint(point.x, point.y)?.closest<HTMLElement>('[data-cell]') ?? null
    for (const other of board!.querySelectorAll('.target')) if (other !== cell) other.classList.remove('target')
    if (!cell || !board!.contains(cell)) {
      line?.remove()
      drop = null
      return
    }
    cell.classList.add('target')
    const cards = [...cell.querySelectorAll<HTMLElement>('[data-card]')].filter((c) => c !== card)
    const next = cards.find((c) => {
      const r = c.getBoundingClientRect()
      return point.y < r.top + r.height / 2
    })
    const last = cards.at(-1)
    drop = {
      cell: cell.dataset.cell as string,
      place: { before: next ? Number(next.dataset.card) : null, after: !next && last ? Number(last.dataset.card) : null }
    }
    const list = cell.querySelector<HTMLElement>('[data-cards]') ?? cell
    if (next) next.before(line!)
    else if (last) last.after(line!)
    else list.append(line!)
  }

  /** Follows the pointer, and scrolls when it rests near an edge. */
  function tick(): void {
    if (!ghost) return
    ghost.style.transform = `translate(${point.x - grip.x}px, ${point.y - grip.y}px) rotate(1.5deg)`
    const view = board!.getBoundingClientRect()
    const push = (at: number, low: number, high: number) => (at < low + EDGE_PX ? -1 : at > high - EDGE_PX ? 1 : 0)
    board!.scrollLeft += 12 * push(point.x, view.left, view.right)
    const page = document.querySelector('.page') as HTMLElement
    const area = page.getBoundingClientRect()
    page.scrollTop += 10 * push(point.y, area.top, area.bottom)
    locate()
    frame = requestAnimationFrame(tick)
  }

  function move(e: PointerEvent): void {
    point = { x: e.clientX, y: e.clientY }
    if (ghost) return e.preventDefault()
    if (Math.hypot(point.x - down.clientX, point.y - down.clientY) < START_PX) return
    if (hold !== null) return finish()
    lift()
  }

  function finish(commit = false): void {
    if (hold !== null) clearTimeout(hold)
    cancelAnimationFrame(frame)
    window.removeEventListener('pointermove', move)
    window.removeEventListener('pointerup', up)
    window.removeEventListener('pointercancel', cancel)
    window.removeEventListener('keydown', key, true)
    window.removeEventListener('touchmove', still)
    if (!ghost) return
    if (commit) locate()
    const landed = commit ? drop : null
    // Preact must find its own elements as it left them.
    line?.remove()
    ghost.remove()
    ghost = null
    card.classList.remove('lifted')
    document.documentElement.classList.remove('dragging')
    for (const cell of board!.querySelectorAll('.target')) cell.classList.remove('target')
    // The click that follows a drag must not open the card.
    const swallow = (e: Event) => (e.stopPropagation(), e.preventDefault())
    window.addEventListener('click', swallow, { capture: true, once: true })
    setTimeout(() => window.removeEventListener('click', swallow, true), 50)
    if (landed && landed.place.before !== id) onDrop(landed)
  }

  const up = (e: PointerEvent) => {
    point = { x: e.clientX, y: e.clientY }
    finish(true)
  }
  const cancel = () => finish()
  const key = (e: KeyboardEvent) => {
    if (e.key !== 'Escape' || !ghost) return
    e.stopPropagation()
    finish()
  }
  const still = (e: TouchEvent) => ghost && e.preventDefault()
  window.addEventListener('pointermove', move)
  window.addEventListener('pointerup', up)
  window.addEventListener('pointercancel', cancel)
  window.addEventListener('keydown', key, true)
  window.addEventListener('touchmove', still, { passive: false })
}
