import { createContext, useContext, useEffect, useRef, useState } from 'react'
import type { HTMLAttributes, ReactNode } from 'react'
import { HolderOutlined } from '@ant-design/icons'
import type { Task, TaskMove } from '../contracts'

type DragState = { id: string; title: string; x: number; y: number; over?: string }
const Drag = createContext<DragState | null>(null)

const underPointer = (x: number, y: number) => document.elementFromPoint(x, y)
const dropTarget = (x: number, y: number) => underPointer(x, y)?.closest<HTMLElement>('[data-task-drop]')

function edgeStep(position: number, start: number, end: number) {
  if (position - start < 25) return -8
  if (end - position < 25) return 8
  return 0
}

function scrollAtPointer(x: number, y: number) {
  const scroller = underPointer(x, y)?.closest<HTMLElement>('.tasks-kanban, .tasks-view-nav, .tasks-list-nav')
  if (scroller && scroller.scrollWidth > scroller.clientWidth) {
    const bounds = scroller.getBoundingClientRect()
    scroller.scrollLeft += edgeStep(x, bounds.left, bounds.right)
  }
  const vertical = edgeStep(y, 0, window.innerHeight)
  if (vertical) window.scrollBy(0, vertical)
}

export function DragLayer({ children, onMove }: { children: ReactNode; onMove: (id: string, move: TaskMove) => void }) {
  const root = useRef<HTMLDivElement>(null)
  const receiver = useRef(onMove)
  receiver.current = onMove
  const [ghost, setGhost] = useState<DragState | null>(null)

  useEffect(() => {
    const surface = root.current
    if (!surface) return
    let drag: { id: string; title: string; pointer: number; startX: number; startY: number; x: number; y: number; moved: boolean } | null = null
    let frame = 0

    function paint() {
      if (!drag?.moved) return
      const { id, title, x, y } = drag
      const over = dropTarget(x, y)?.dataset.taskDrop
      setGhost(previous => previous?.id === id && previous.x === x && previous.y === y && previous.over === over
        ? previous : { id, title, x, y, over })
    }
    function scroll() {
      if (!drag?.moved) return
      scrollAtPointer(drag.x, drag.y)
      paint()
      frame = requestAnimationFrame(scroll)
    }
    function start(event: PointerEvent) {
      if (drag || event.button !== 0 || !event.isPrimary) return
      if (!(event.target instanceof Element)) return
      const handle = event.target.closest<HTMLButtonElement>('[data-task-handle]')
      if (!handle?.dataset.taskHandle) return
      event.preventDefault()
      const { pointerId, clientX: x, clientY: y } = event
      drag = { id: handle.dataset.taskHandle, title: handle.dataset.taskTitle ?? '', pointer: pointerId, startX: x, startY: y, x, y, moved: false }
      handle.focus({ preventScroll: true })
    }
    function move(event: PointerEvent) {
      if (!drag || drag.pointer !== event.pointerId) return
      drag.x = event.clientX
      drag.y = event.clientY
      if (!drag.moved && Math.hypot(drag.x - drag.startX, drag.y - drag.startY) > 7) {
        drag.moved = true
        frame = requestAnimationFrame(scroll)
      }
      if (drag.moved) paint()
    }
    function reset() {
      drag = null
      cancelAnimationFrame(frame)
      setGhost(null)
    }
    function end(event: PointerEvent) {
      if (!drag || drag.pointer !== event.pointerId) return
      const { id, moved } = drag
      reset()
      if (!moved || event.type === 'pointercancel') return
      const target = dropTarget(event.clientX, event.clientY)
      if (!target?.dataset.taskDrop) return
      const input = JSON.parse(target.dataset.taskDrop) as TaskMove
      if (input.targetId === id) return
      if (input.targetId) {
        const bounds = target.getBoundingClientRect()
        input.after = event.clientY > bounds.top + bounds.height / 2
      }
      receiver.current(id, input)
    }
    function key(event: KeyboardEvent) {
      if (event.key === 'Escape' && drag) reset()
    }

    surface.addEventListener('pointerdown', start, true)
    window.addEventListener('pointermove', move, true)
    window.addEventListener('pointerup', end, true)
    window.addEventListener('pointercancel', end, true)
    window.addEventListener('blur', reset)
    window.addEventListener('keydown', key)
    return () => {
      surface.removeEventListener('pointerdown', start, true)
      window.removeEventListener('pointermove', move, true)
      window.removeEventListener('pointerup', end, true)
      window.removeEventListener('pointercancel', end, true)
      window.removeEventListener('blur', reset)
      window.removeEventListener('keydown', key)
      cancelAnimationFrame(frame)
    }
  }, [])

  return <Drag.Provider value={ghost}>
    <div ref={root} style={{ display: 'contents' }}>{children}</div>
    {ghost && <div className="tasks-drag-ghost" style={{ left: ghost.x + 12, top: ghost.y + 12 }} aria-hidden="true">
      {ghost.title}
    </div>}
  </Drag.Provider>
}

export function DragHandle({ task }: { task: Task }) {
  return <button type="button" className="tasks-drag-handle" aria-label="Перетащить задачу" title="Перетащить задачу"
    tabIndex={-1} data-task-handle={task.id} data-task-title={task.title}><HolderOutlined /></button>
}

export function Drop({ move, children, className, ...props }: HTMLAttributes<HTMLDivElement> & { move?: TaskMove }) {
  const drag = useContext(Drag)
  const data = move && JSON.stringify(move)
  const highlighted = Boolean(data && drag?.over === data && move?.targetId !== drag.id)
  return <div {...props} className={`${className ?? ''}${highlighted ? ' tasks-drop-active' : ''}`}
    data-task-drop={data}>{children}</div>
}
