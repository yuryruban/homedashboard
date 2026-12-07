import { DndContext, KeyboardSensor, PointerSensor, closestCenter, useSensor, useSensors } from '@dnd-kit/core'
import { SortableContext, arrayMove, sortableKeyboardCoordinates, useSortable, verticalListSortingStrategy } from '@dnd-kit/sortable'
import { CSS } from '@dnd-kit/utilities'
import { HolderOutlined } from '@ant-design/icons'
import { Button } from 'antd'
import type { ReactNode } from 'react'

function Row({ id, children }: { id: string; children: ReactNode }) {
  const { setNodeRef, setActivatorNodeRef, attributes, listeners, transform, transition, isDragging } = useSortable({ id })
  return <div ref={setNodeRef} className="sortable-row" style={{
    transform: CSS.Transform.toString(transform), transition, position: 'relative', zIndex: isDragging ? 2 : undefined,
  }}>
    <Button type="text" ref={setActivatorNodeRef} className="drag-handle" icon={<HolderOutlined />}
      {...attributes} {...listeners} aria-label="Переместить" />
    <div className="sortable-content">{children}</div>
  </div>
}

export function Sortable<T>({ items, identify, move, render }: {
  items: T[]; identify: (item: T) => string; move: (items: T[]) => void; render: (item: T) => ReactNode
}) {
  const sensors = useSensors(useSensor(PointerSensor, { activationConstraint: { distance: 6 } }),
    useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates }))
  const ids = items.map(identify)
  return <DndContext sensors={sensors} collisionDetection={closestCenter} onDragEnd={({ active, over }) => {
    if (over && active.id !== over.id) move(arrayMove(items, ids.indexOf(String(active.id)), ids.indexOf(String(over.id))))
  }}>
    <SortableContext items={ids} strategy={verticalListSortingStrategy}>
      {items.map(item => <Row key={identify(item)} id={identify(item)}>{render(item)}</Row>)}
    </SortableContext>
  </DndContext>
}
