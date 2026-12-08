import { useEffect, useState } from 'react'
import type { CSSProperties } from 'react'
import { Button, Checkbox, Collapse, Drawer, Flex, Input, Select, Tag, Typography } from 'antd'
import { CheckOutlined, PlusOutlined, StarFilled, StarOutlined } from '@ant-design/icons'
import type { Entry, Exercise, Settings, Workout } from '../contracts'
import { muscleGroup } from '../classification'
import { ExerciseDetailsBody } from './exercise-details'
import { ExerciseForm, blankExercise } from './exercise-editor'
import { ExerciseCategories, ExercisePhoto, MuscleTags, difficulties, kinds, labelsOptions, useExerciseHistory, useLibrary, useLibraryTheme } from './exercise-library'
import type { Filters } from './exercise-library'
import { DragHandle } from './routine-controls'
import { DataState, Empty, options, sportNames, useData, useWrite, planSummary } from './shared'
import { recentPlans, useStored } from './template-tools'

export function Thumbnail({ exercise }: { exercise: Exercise }) { return <ExercisePhoto value={exercise} compact /> }
type PickerFilters = Filters & { recent?: boolean; muscle?: string }
const emptyFilters: PickerFilters = { q: '' }

export function ExercisePicker({ sport, prefs, items, replace, scope, onAdd, onCancel }: {
  sport?: Exercise['sport']; prefs: Settings; items: Entry[]; replace?: Entry; scope?: string
  onAdd: (exercises: Exercise[], before?: string) => void; onCancel?: () => void
}) {
  const catalog = useData<Exercise[]>('exercises')
  const colors = useLibraryTheme()
  const workouts = useData<Workout[]>('workouts')
  const usage = useExerciseHistory(workouts.data)
  const favorite = useWrite('exercise-batch')
  const [stored, store] = useStored('traning.picker.filters', emptyFilters)
  const [replacementFilters, setReplacementFilters] = useState<{ id: string; filters: PickerFilters }>()
  const [chosen, setChosen] = useState<string[]>([])
  const [detail, setDetail] = useState<Exercise>()
  const [creating, setCreating] = useState<Exercise>()
  const [limit, setLimit] = useState(48)
  const raw: PickerFilters = replace ? replacementFilters?.id === replace.id ? replacementFilters.filters :
    { q: '', muscles: replace.exercise.primary.slice(0, 1).map(muscleGroup), sport: replace.exercise.sport, includeSecondary: true } : stored
  const filters: PickerFilters = { ...raw, sport: raw.sport ?? sport ?? 'all', muscles: raw.muscles ?? (raw.muscle ? [raw.muscle] : undefined) }
  const setFilters = (next: PickerFilters) => {
    const clean = { ...next, muscle: undefined }
    if (replace) setReplacementFilters({ id: replace.id, filters: clean })
    else store(clean)
    setLimit(48)
  }
  const visible = useLibrary(catalog.data, filters, usage, filters.recent ? 'recent' : 'all')
  const recent = recentPlans(workouts.data ?? [])
  const equipment = labelsOptions((catalog.data ?? []).flatMap(value => value.equipment))
  const selected = new Set(items.map(item => item.exercise.id))
  const groups = new Map<string, Exercise[]>()
  for (const item of visible.slice(0, limit)) {
    const group = muscleGroup(item.primary[0] ?? 'Другие упражнения')
    const rows = groups.get(group) ?? []
    rows.push(item); groups.set(group, rows)
  }
  useEffect(() => { setDetail(undefined); setChosen([]); setCreating(undefined) }, [replace?.id])
  const chooseBatch = () => {
    const ids = new Set(chosen)
    onAdd((catalog.data ?? []).filter(value => !value.archived && ids.has(value.id)))
    setChosen([])
  }
  return <div className="traning-picker" style={{ ...colors, '--work-card': colors['--lib-pane' as keyof typeof colors],
    '--work-border': colors['--lib-line' as keyof typeof colors], '--work-primary': colors['--lib-accent' as keyof typeof colors],
    '--work-tint': colors['--lib-tint' as keyof typeof colors], '--work-soft': colors['--lib-bg' as keyof typeof colors] } as CSSProperties}>
    <div hidden={!!detail || !!creating}>
      <div className="traning-picker-tools">
        <Flex align="center" justify="space-between" gap={6} wrap>
          <Typography.Text strong>{replace ? 'Замена упражнения' : 'Каталог упражнений'}</Typography.Text>
          <Flex gap={4} wrap>
            <Button size="small" onClick={() => setCreating(blankExercise(replace?.exercise.sport ?? sport))}>Новое упражнение</Button>
            {onCancel && <Button size="small" type="text" onClick={onCancel}>К составу</Button>}
          </Flex>
        </Flex>
        {replace && <Typography.Text type="secondary">{replace.exercise.name}</Typography.Text>}
        <Input.Search aria-label="Поиск упражнений" allowClear placeholder="Название, мышцы, оборудование или тег"
          value={filters.q} onChange={event => setFilters({ ...raw, q: event.target.value })} />
        <ExerciseCategories filters={filters} onChange={next => setFilters({ ...raw, ...next })} />
        <Flex gap={5} wrap>
          <Select aria-label="Вид спорта упражнений" size="small" value={filters.sport}
            options={[{ label: 'Все виды спорта', value: 'all' }, ...options(sportNames)]}
            onChange={sport => setFilters({ ...raw, sport, category: undefined, muscles: undefined })} />
          <Select aria-label="Тип упражнения" size="small" value={filters.kind} allowClear placeholder="Тип" options={options(kinds)}
            onChange={kind => setFilters({ ...raw, kind })} />
          <Select aria-label="Оборудование" size="small" value={filters.equipment} allowClear placeholder="Оборудование" options={equipment}
            onChange={equipment => setFilters({ ...raw, equipment })} />
          <Select aria-label="Сложность упражнения" size="small" value={filters.difficulty} allowClear placeholder="Сложность" options={options(difficulties)}
            onChange={difficulty => setFilters({ ...raw, difficulty })} />
          <Collapse ghost size="small" items={[{ key: 'extra', label: 'Мышцы', children: <Flex gap={5} wrap>
            <Select mode="multiple" aria-label="Группа мышц упражнений" value={filters.muscles} allowClear placeholder="Мышцы"
              options={labelsOptions((catalog.data ?? []).flatMap(item => [...item.primary, ...item.secondary]).flatMap(value => [value, muscleGroup(value)]))}
              onChange={muscles => setFilters({ ...raw, muscles })} />
            <Checkbox checked={filters.includeSecondary} onChange={event => setFilters({ ...raw, includeSecondary: event.target.checked })}>Доп. мышцы</Checkbox>
          </Flex> }]} />
        </Flex>
        <Flex gap={8} wrap align="center">
          <Checkbox checked={!!filters.favorite} onChange={event => setFilters({ ...raw, favorite: event.target.checked })}>Избранные</Checkbox>
          <Checkbox checked={!!filters.recent} onChange={event => setFilters({ ...raw, recent: event.target.checked })}>Недавние</Checkbox>
          <Button type="link" size="small" onClick={() => setFilters({ ...emptyFilters, sport: 'all' })}>Сбросить</Button>
        </Flex>
      </div>
      <div className="traning-picker-results">
        <DataState query={catalog} />
        {catalog.data && !visible.length && <Empty text="Упражнения не найдены" />}
        {[...groups].map(([group, entries]) => <details key={group} open>
          <summary>{group} <Typography.Text type="secondary">{entries.length}</Typography.Text></summary>
          {entries.map(exercise => <div className="traning-picker-row" key={exercise.id} data-added={selected.has(exercise.id)}>
            {!replace && <Checkbox aria-label={'Выбрать ' + exercise.name} checked={chosen.includes(exercise.id)} onChange={event =>
              setChosen(event.target.checked ? [...chosen, exercise.id] : chosen.filter(id => id !== exercise.id))} />}
            <button type="button" className="traning-picker-image" aria-label={'Техника: ' + exercise.name} onClick={() => setDetail(exercise)}>
              <Thumbnail exercise={exercise} /></button>
            <div className="traning-picker-name">
              <button type="button" className="traning-picker-title" onClick={() => setDetail(exercise)}>{exercise.name}</button>
              <MuscleTags value={exercise} compact />
              <Typography.Text type="secondary">{kinds[exercise.kind]} · {exercise.equipment.join(', ') || 'Без оборудования'}</Typography.Text>
              {recent.has(exercise.id) && <Typography.Text type="secondary">Последний результат · {planSummary(recent.get(exercise.id)!, prefs) || 'выполнено'}</Typography.Text>}
              {selected.has(exercise.id) && <Tag className="traning-picker-added" icon={<CheckOutlined />}>В составе</Tag>}
            </div>
            <Flex className="traning-picker-actions" align="center" gap={1} wrap>
              <Button type="text" icon={exercise.favorite ? <StarFilled /> : <StarOutlined />} title="Избранное"
                aria-label={(exercise.favorite ? 'Убрать из избранного: ' : 'В избранное: ') + exercise.name}
                onClick={() => favorite.mutate({ action: 'update', ids: [exercise.id], changes: { favorite: !exercise.favorite } })} />
              {!replace && scope && <DragHandle scope={scope} onDrop={target => onAdd([exercise], target)} label={'Перетащить из каталога: ' + exercise.name} />}
              <Button type={replace ? 'default' : 'primary'} size="small" icon={replace ? undefined : <PlusOutlined />}
                title={replace ? 'Заменить' : 'Добавить упражнение'} aria-label={(replace ? 'Заменить на ' : 'Добавить ') + exercise.name}
                onClick={() => onAdd([exercise])}>{replace ? 'Заменить' : undefined}</Button>
            </Flex>
          </div>)}
        </details>)}
        {visible.length > limit && <Button block onClick={() => setLimit(limit + 48)}>Ещё упражнения ({visible.length - limit})</Button>}
      </div>
      {!replace && !!chosen.length && <div className="traning-picker-batch">
        <Button type="primary" block onClick={chooseBatch}>Добавить выбранные ({chosen.length})</Button>
      </div>}
    </div>
    {detail && <div className="traning-picker-detail"><Button onClick={() => setDetail(undefined)}>К упражнениям</Button>
      <Typography.Title level={4}>{detail.name}</Typography.Title><ExerciseDetailsBody key={detail.id} value={detail} /></div>}
    {creating && <div className="traning-inline-editor">
      <ExerciseForm key={creating.id} initial={creating} draftKey={'traning.exercise-draft.inline.' + (replace?.exercise.sport ?? sport ?? 'all')}
        catalog={catalog.data ?? []} inline onCancel={() => setCreating(undefined)} onSaved={item => {
          setCreating(undefined); onAdd([item])
        }} />
    </div>}
  </div>
}
export function ExerciseDrawer({ open, onClose, ...props }: { open: boolean; onClose: () => void } & Parameters<typeof ExercisePicker>[0]) {
  return <Drawer open={open} onClose={onClose} title={props.replace ? 'Заменить упражнение' : 'Добавить упражнения'}
    className="traning-exercise-drawer" size="min(600px, 100vw)" styles={{ body: { padding: 12 } }}>
    <ExercisePicker {...props} onAdd={(items, before) => { props.onAdd(items, before); onClose() }} />
  </Drawer>
}

