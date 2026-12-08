import { useRef } from 'react'
import type { PointerEvent } from 'react'
import { Button, Flex } from 'antd'
import type { Entry, Exercise, Settings, Template } from '../contracts'
import { fieldsFor } from './shared'

export const blankTemplate = (): Template => ({ id: crypto.randomUUID(), name: '', sport: 'strength',
  description: '', note: '', minutes: 60, items: [], archived: false })
export function snapshot(exercise: Exercise, prefs: Settings): Entry {
  const { suggestedSets, suggestedReps, restSeconds } = exercise
  return { id: crypto.randomUUID(), exercise, note: '', plan: {
    ...(exercise.sport === 'strength' || exercise.loadKind === 'static' ? { sets: suggestedSets,
      reps: exercise.loadKind === 'static' ? undefined : suggestedReps, restSeconds: restSeconds ?? prefs.restSeconds } : {}),
    ...(exercise.sport === 'boxing' ? { roundSeconds: prefs.roundSeconds, restSeconds: restSeconds ?? prefs.restSeconds } : {}),
  } }
}
export function reorder<T extends { id: string }>(values: T[], from: string, to: string) {
  const before = values.findIndex(value => value.id === from)
  const after = values.findIndex(value => value.id === to)
  if (before < 0 || after < 0 || before === after) return values
  const next = [...values]
  next.splice(before, 1)
  next.splice(after, 0, values[before])
  return next
}
export function DragHandle({ onDrop, scope, label }: { onDrop: (target: string) => void; scope: string; label: string }) {
  const start = useRef<{ x: number; y: number }>(undefined)
  const over = useRef<HTMLElement>(undefined)
  function targetAt(event: PointerEvent<HTMLElement>) {
    const target = document.elementFromPoint(event.clientX, event.clientY)?.closest<HTMLElement>('[data-traning-drop]')
    return target?.dataset.traningScope === scope ? target : undefined
  }
  function clear() {
    over.current?.removeAttribute('data-traning-over')
    over.current = undefined
    start.current = undefined
  }
  function move(event: PointerEvent<HTMLElement>) {
    if (!start.current || Math.hypot(event.clientX - start.current.x, event.clientY - start.current.y) < 5) return
    const target = targetAt(event)
    if (target !== over.current) {
      over.current?.removeAttribute('data-traning-over')
      target?.setAttribute('data-traning-over', '')
      over.current = target
    }
    if (event.clientY < 105) window.scrollBy(0, -12)
    else if (event.clientY > window.innerHeight - 85) window.scrollBy(0, 12)
  }
  function release(event: PointerEvent<HTMLElement>) {
    const dragging = start.current && Math.hypot(event.clientX - start.current.x, event.clientY - start.current.y) >= 5
    const id = dragging ? targetAt(event)?.dataset.traningDrop : undefined
    clear()
    if (id) onDrop(id)
  }
  return <Button size="small" className="traning-handle" type="text" aria-label={label}
    title={label} onPointerDown={event => {
      if (event.button !== 0) return
      start.current = { x: event.clientX, y: event.clientY }
      event.currentTarget.setPointerCapture(event.pointerId)
    }} onPointerMove={move} onPointerUp={release} onLostPointerCapture={clear}>⠿</Button>
}
export function ReorderActions({ entries, item, scope, change }: {
  entries: Entry[]; item: Entry; scope: string; change: (entries: Entry[]) => void
}) {
  const index = entries.findIndex(value => value.id === item.id)
  return <Flex align="center" gap={2}>
    <DragHandle scope={scope} onDrop={target => change(reorder(entries, item.id, target))} label={'Перетащить ' + item.exercise.name} />
    <Button size="small" aria-label="Выше" disabled={index < 1} onClick={() => change(reorder(entries, item.id, entries[index - 1].id))}>↑</Button>
    <Button size="small" aria-label="Ниже" disabled={index >= entries.length - 1} onClick={() => change(reorder(entries, item.id, entries[index + 1].id))}>↓</Button>
  </Flex>
}
export function replaceEntry(item: Entry, exercise: Exercise, prefs: Settings): Entry {
  if (item.exercise.id === exercise.id) return item
  const next = snapshot(exercise, prefs)
  const compatible = fieldsFor(exercise, false).filter(key => fieldsFor(item.exercise, false).includes(key))
  for (const key of compatible) {
    if (item.plan[key] !== undefined) next.plan[key] = item.plan[key]
  }
  return { ...next, note: item.note }
}
