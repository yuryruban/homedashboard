import { useMemo, useRef, useState } from 'react'
import { Link, useNavigate, useSearchParams } from 'react-router-dom'
import { Alert, App, Button, Checkbox, Collapse, Dropdown, Flex, Grid, Input, InputNumber, Progress, Select, Tag, Typography, theme } from 'antd'
import { ArrowDownOutlined, ArrowLeftOutlined, ArrowUpOutlined, DeleteOutlined, EditOutlined, MoreOutlined, PlusOutlined, SaveOutlined } from '@ant-design/icons'
import type { Entry, Exercise, Plan, Settings, Template, Workout } from '../contracts'
import { template } from '../contracts'
import { ExerciseDetails } from './catalog'
import { ExerciseDrawer, ExercisePicker, Thumbnail } from './exercise-picker'
import { blankTemplate, DragHandle, reorder, replaceEntry, snapshot } from './routine-controls'
import { DataState, Empty, Numbers, Screen, fieldsFor, options, planSummary, root, sportNames, useData, usePrefs, useWrite } from './shared'
import { recentPlans, summarize, useStored } from './template-tools'
import type { CSSProperties } from 'react'

const quick = [[2, 12], [3, 8], [3, 10], [3, 12], [4, 6], [4, 8], [4, 10], [4, 12]] as const
const bulkKeys = ['sets', 'reps', 'restSeconds'] as const
type Draft = { value: Template; automatic: boolean; edited: boolean }

export function TemplateBuilderPage() {
  const [params] = useSearchParams()
  const id = params.get('template')
  const templates = useData<Template[]>('templates')
  const preferences = usePrefs()
  const existing = templates.data?.find(value => value.id === id)
  return <Screen route="template-builder" compact actions={<Link aria-label="К шаблонам" to={'/' + root + 'templates'}><ArrowLeftOutlined /> К шаблонам</Link>}>
    <DataState query={preferences} />
    {id && <DataState query={templates} />}
    {id && templates.data && !existing && <Empty text="Шаблон не найден" />}
    {preferences.data && (!id || existing) && <Builder key={id ?? 'new'} existing={existing} prefs={preferences.data} />}
  </Screen>
}

function Builder({ existing, prefs }: { existing?: Template; prefs: Settings }) {
  const { message } = App.useApp()
  const { token } = theme.useToken()
  const desktop = Grid.useBreakpoint().lg
  const navigate = useNavigate()
  const draftsKey = 'traning.builder.' + (existing?.id ?? 'new')
  const [draft, store] = useStored<Draft>(draftsKey, { value: existing ?? blankTemplate(), automatic: !existing, edited: false })
  const value = draft.value
  const scope = value.id
  const [pickerOpen, setPickerOpen] = useState(false)
  const [replacement, setReplacement] = useState<Entry>()
  const [detail, setDetail] = useState<Exercise>()
  const [marked, setMarked] = useState<string[]>([])
  const [bulk, setBulk] = useState<Plan>({})
  const [removed, setRemoved] = useState<{ item: Entry; index: number }>()
  const [error, setError] = useState('')
  const workouts = useData<Workout[]>('workouts')
  const past = useMemo(() => recentPlans(workouts.data ?? []), [workouts.data])
  const save = useWrite<Template>('templates')
  const summary = useMemo(() => summarize(value.items), [value.items])
  const catalog = useRef<HTMLElement>(null)
  const update = (value: Template, automatic = draft.automatic) => store({ value, automatic, edited: true })
  const setItems = (items: Entry[]) => update({ ...value, items })
  const updateItem = (item: Entry) => setItems(value.items.map(row => row.id === item.id ? item : row))
  const closePicker = () => { setReplacement(undefined); setPickerOpen(false) }
  function add(exercises: Exercise[], before?: string) {
    if (!exercises.length) return
    if (replacement) {
      setItems(value.items.map(item => item.id === replacement.id ? replaceEntry(item, exercises[0], prefs) : item))
      setMarked(marked.filter(id => id !== replacement.id))
      closePicker()
      return
    }
    const newEntries = exercises.map(exercise => snapshot(exercise, prefs))
    const index = before ? value.items.findIndex(item => item.id === before) : -1
    setItems(index < 0 ? [...value.items, ...newEntries] :
      [...value.items.slice(0, index), ...newEntries, ...value.items.slice(index)])
    if (!desktop) closePicker()
  }
  function beginReplace(item: Entry) {
    setReplacement(item)
    setPickerOpen(true)
    if (desktop) catalog.current?.querySelector('input')?.focus({ preventScroll: true })
  }
  function submit() {
    const minutes = draft.automatic ? Math.max(1, Math.min(1440, summary.minutes || value.minutes)) : value.minutes
    const parsed = template.safeParse({ ...value, minutes })
    if (!parsed.success) {
      setError(!value.name.trim() ? 'Укажите название шаблона' : 'Проверьте длительность, числовые поля и комментарии')
      return
    }
    setError('')
    save.mutate(parsed.data, { onSuccess: () => {
      try { localStorage.removeItem(draftsKey) } catch { /* storage may be unavailable */ }
      void message.success('Шаблон сохранён')
      navigate('/' + root + 'templates')
    } })
  }
  function remove(item: Entry, index: number) {
    setRemoved({ item, index })
    setItems(value.items.filter(row => row.id !== item.id))
    setMarked(marked.filter(id => id !== item.id))
  }
  function undo() {
    if (!removed) return
    const items = [...value.items]
    items.splice(removed.index, 0, removed.item)
    setItems(items)
    setRemoved(undefined)
  }
  function applyBulk() {
    setItems(value.items.map(item => {
      if (!marked.includes(item.id)) return item
      const plan = { ...item.plan }
      for (const key of bulkKeys) if (bulk[key] !== undefined && fieldsFor(item.exercise, false).includes(key)) plan[key] = bulk[key]
      return { ...item, plan }
    }))
    void message.success('Параметры применены')
  }
  const picker = { sport: value.sport, prefs, items: value.items, replace: replacement, onAdd: add }
  const duration = draft.automatic ? Math.max(1, Math.min(1440, summary.minutes || value.minutes)) : value.minutes
  return <div className="traning-workspace" style={{
    '--work-card': token.colorBgContainer, '--work-border': token.colorBorderSecondary, '--work-soft': token.colorFillQuaternary,
    '--work-primary': token.colorPrimary, '--work-tint': token.colorPrimaryBg, '--work-muted': token.colorTextSecondary,
  } as CSSProperties}>
    <section className="traning-workspace-toolbar" aria-label="Параметры шаблона">
      <label className="traning-builder-name"><span>Название</span><Input maxLength={160} aria-label="Название шаблона"
        value={value.name} placeholder="Название тренировки" onChange={event => update({ ...value, name: event.target.value })} /></label>
      <label><span>Вид спорта</span><Select aria-label="Вид спорта" value={value.sport}
        options={options(sportNames).filter(option => prefs.sports.includes(option.value) || option.value === value.sport)}
        onChange={sport => update({ ...value, sport })} /></label>
      <label><span>План, мин</span><InputNumber min={1} max={1440} precision={0} aria-label="Длительность, минуты"
        inputMode="numeric" value={duration} onChange={minutes => { if (minutes) update({ ...value, minutes }, false) }} /></label>
      <Flex className="traning-builder-actions" gap={6} wrap align="center">
        <Button className="traning-builder-mobile" icon={<PlusOutlined />} aria-label="Добавить упражнения" onClick={() => setPickerOpen(true)}>Добавить упражнения</Button>
        <Button type="primary" icon={<SaveOutlined />} aria-label="Сохранить" loading={save.isPending} onClick={submit}>Сохранить</Button>
      </Flex>
      <Typography.Text type="secondary" className="traning-builder-status" role="status">{value.items.length} упр.
        {draft.edited ? ' · Черновик' : ''}</Typography.Text>
    </section>
    {(error || save.error) && <Alert type="error" title={error || save.error?.message} />}
    <div className="traning-workspace-grid">
      {desktop && <aside ref={catalog} className="traning-workspace-catalog">
        <ExercisePicker {...picker} scope={scope} onCancel={replacement ? closePicker : undefined} />
      </aside>}
      <section className="traning-workspace-composition" aria-label="Состав тренировки" data-traning-drop="end" data-traning-scope={scope}>
        <Flex justify="space-between" align="center" wrap gap={8}>
          <Typography.Title level={3} style={{ margin: 0 }}>Состав</Typography.Title>
          <Typography.Text type="secondary">{value.items.length} упр. {summary.sets ? '· ' + summary.sets + ' подх. · ' + summary.reps + ' повт.' : ''}
            {summary.minutes ? ' · ≈ ' + summary.minutes + ' мин' : ''}</Typography.Text>
        </Flex>
        {summary.load.length > 0 && <div className="traning-muscle-tags">
          {summary.load.slice(0, 5).map(([muscle]) => <Tag color="blue" key={muscle}>{muscle}</Tag>)}
        </div>}
        <Collapse size="small" items={[{ key: 'notes', label: 'Описание и комментарии', children: <Flex vertical gap={8}>
          <Input.TextArea aria-label="Описание шаблона" placeholder="Описание" rows={2} maxLength={5000} value={value.description}
            onChange={event => update({ ...value, description: event.target.value })} />
          <Input.TextArea aria-label="Комментарии к шаблону" placeholder="Комментарии" rows={2} maxLength={5000} value={value.note}
            onChange={event => update({ ...value, note: event.target.value })} />
        </Flex> }]} />
        {!!marked.length && <div className="traning-builder-bulk">
          <Typography.Text strong>Выбрано {marked.length}</Typography.Text>
          <Numbers fields={[...bulkKeys]} value={bulk} onChange={setBulk} prefs={prefs} />
          <Button type="primary" size="small" disabled={!bulkKeys.some(key => bulk[key] !== undefined)} onClick={applyBulk}>Применить</Button>
          <Button size="small" onClick={() => setMarked([])}>Снять выбор</Button>
        </div>}
        {removed && <Alert type="info" title={removed.item.exercise.name + ' · удалено'} closable onClose={() => setRemoved(undefined)}
          action={<Button size="small" onClick={undo}>Отменить</Button>} />}
        {!value.items.length && <Empty text="Добавьте упражнения из каталога" />}
        <ol className="traning-builder-rows">
          {value.items.map((item, index) => {
            const fields = fieldsFor(item.exercise, false)
            const last = past.get(item.exercise.id)
            return <li key={item.id} className="traning-builder-row" data-traning-drop={item.id} data-traning-scope={scope}>
              <div className="traning-builder-row-head">
                <Checkbox aria-label={'Выбрать в составе: ' + item.exercise.name} checked={marked.includes(item.id)}
                  onChange={event => setMarked(event.target.checked ? [...marked, item.id] : marked.filter(id => id !== item.id))} />
                <Typography.Text type="secondary">{index + 1}</Typography.Text>
                <DragHandle scope={scope} label={'Перетащить в составе: ' + item.exercise.name} onDrop={target => {
                  const to = target === 'end' ? value.items.at(-1)?.id : target
                  if (to) setItems(reorder(value.items, item.id, to))
                }} />
                <Thumbnail exercise={item.exercise} />
                <div className="traning-builder-row-name">
                  <button type="button" className="traning-picker-title" onClick={() => setDetail(item.exercise)}>{item.exercise.name}</button>
                  <Typography.Text type="secondary">{item.exercise.primary.join(', ')}</Typography.Text>
                </div>
                <Dropdown trigger={['click']} menu={{ items: [
                  { key: 'replace', label: 'Заменить', icon: <EditOutlined /> },
                  { key: 'copy', label: 'Копировать' },
                  { key: 'up', label: 'Переместить выше', icon: <ArrowUpOutlined />, disabled: index === 0 },
                  { key: 'down', label: 'Переместить ниже', icon: <ArrowDownOutlined />, disabled: index === value.items.length - 1 },
                  { key: 'technique', label: 'Техника выполнения' },
                  { key: 'remove', label: 'Удалить', icon: <DeleteOutlined />, danger: true },
                ], onClick: ({ key }) => {
                  if (key === 'replace') beginReplace(item)
                  if (key === 'copy') setItems([...value.items.slice(0, index + 1), { ...item, id: crypto.randomUUID() }, ...value.items.slice(index + 1)])
                  if (key === 'up' || key === 'down') setItems(reorder(value.items, item.id, value.items[index + (key === 'up' ? -1 : 1)].id))
                  if (key === 'technique') setDetail(item.exercise)
                  if (key === 'remove') remove(item, index)
                } }}><Button type="text" aria-label={'Действия с упражнением: ' + item.exercise.name} icon={<MoreOutlined />} /></Dropdown>
              </div>
              <Numbers fields={fields.slice(0, 4)} value={item.plan} onChange={plan => updateItem({ ...item, plan })} prefs={prefs} />
              {last && <Flex className="traning-builder-recent" gap={8} align="center" wrap>
                <Typography.Text type="secondary">Последний результат · {planSummary(last, prefs) || 'выполнено'}</Typography.Text>
                <Button size="small" onClick={() => updateItem({ ...item, plan: {
                  ...item.plan, ...Object.fromEntries(fields.filter(field => last[field] !== undefined).map(field => [field, last[field]])),
                } })}>Применить</Button>
              </Flex>}
              <details className="traning-row-details">
                <summary>Параметры и комментарий</summary>
                {fields.length > 4 && <Numbers fields={fields.slice(4)} value={item.plan} onChange={plan => updateItem({ ...item, plan })} prefs={prefs} />}
                {item.exercise.sport === 'strength' && <Flex gap={4} wrap>{quick.map(([sets, reps]) =>
                  <Button key={sets + 'x' + reps} size="small" onClick={() => updateItem({ ...item, plan: { ...item.plan, sets, reps } })}>{sets} × {reps}</Button>)}</Flex>}
                <Input aria-label={'Комментарий: ' + item.exercise.name} placeholder="Комментарий" maxLength={5000}
                  value={item.note} onChange={event => updateItem({ ...item, note: event.target.value })} />
              </details>
            </li>
          })}
        </ol>
        {desktop && <div className="traning-builder-drop" data-traning-drop="end" data-traning-scope={scope}>Перетащите упражнение сюда</div>}
        {value.items.length > 0 && <Collapse size="small" items={[{ key: 'summary', label: 'Распределение нагрузки', children: <Flex vertical gap={6}>
          <Typography.Text>{summary.minutes ? 'Оценка ' + summary.minutes + ' мин с учётом отдыха' : 'Добавьте время или подходы для оценки длительности'}</Typography.Text>
          {!draft.automatic && <Button size="small" onClick={() => update(value, true)}>Использовать расчётную длительность</Button>}
          {summary.sets > 0 && summary.load.filter(([, sets]) => sets > 0).map(([muscle, sets]) => <div key={muscle}>
            <Typography.Text>{muscle} · {Math.round(sets * 10) / 10} подх.</Typography.Text>
            <Progress size="small" percent={Math.round(sets / summary.sets * 100)} showInfo={false} />
          </div>)}
        </Flex> }]} />}
      </section>
    </div>
    {!desktop && <ExerciseDrawer {...picker} open={pickerOpen} onClose={closePicker} />}
    <ExerciseDetails value={detail} close={() => setDetail(undefined)} />
  </div>
}
