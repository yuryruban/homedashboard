import { useEffect, useRef, useState } from 'react'
import { Alert, Button, Card, Checkbox, Collapse, Drawer, Flex, Form, Grid, Input, InputNumber, Select, Typography } from 'antd'
import { DeleteOutlined, PlusOutlined } from '@ant-design/icons'
import { Failure, Loading } from '../../../packages/ui'
import { terminal } from '../constants'
import type { Preferences, RecurrenceRule, ReminderRule, Task, TaskCreate } from '../contracts'
import { fromLocal, localDateTime } from '../dates'
import { useTask, useTaskMutation } from './api'
import { Files } from './files'
import { dateLabel, options, priorityOptions, weekdayOptions } from './labels'
import { Markdown } from './markdown'
import { QuickAdd } from './widgets'

const { Text } = Typography
const frequencyNames = {
  daily: 'Ежедневно', workdays: 'По рабочим дням', weekly: 'Еженедельно', monthly: 'Ежемесячно',
  yearly: 'Ежегодно', custom: 'Свой интервал',
}
const unitNames = { days: 'Дни', weeks: 'Недели', months: 'Месяцы', years: 'Годы' }
type ReminderDraft = { id: string; kind: ReminderRule['kind']; at?: string; minutes?: number }
type Draft = Omit<TaskCreate, 'reminders'> & { reminders?: ReminderDraft[] }

function inputDate(value: string | null | undefined, zone: string) {
  return value ? localDateTime(value, zone) : ''
}
function dateValue(value: string | null | undefined, zone: string, original?: string | null) {
  if (!value) return null
  if (original && inputDate(original, zone) === value) return original
  return fromLocal(value.slice(0, 19), zone).toISOString()
}

function editable(task: Task): TaskCreate {
  const { title, description, statusId, priority, listId, tagIds, startAt, dueAt, duration,
    parentId, checklist, links, reminders, recurrence, external, allDay } = task
  return { title, description, statusId, priority, listId, tagIds, startAt, dueAt, duration,
    parentId, checklist, links, reminders, recurrence, external, allDay }
}
function initial(task: Task | undefined, context: Omit<TaskCreate, 'title'>, preferences: Preferences): Draft {
  const { timeZone, settings } = preferences
  const value = task ? editable(task) : {
    title: '', statusId: settings.defaultStatus, priority: settings.defaultPriority, tagIds: [],
    checklist: [], links: [], recurrence: null,
    reminders: settings.defaultReminderMinutes === null ? [] : [
      { id: crypto.randomUUID(), kind: 'relative' as const, minutes: settings.defaultReminderMinutes },
    ],
    ...context,
  }
  return { ...value, startAt: inputDate(value.startAt, timeZone), dueAt: inputDate(value.dueAt, timeZone),
    reminders: value.reminders?.map(rule => rule.kind === 'absolute' ? { ...rule, at: inputDate(rule.at, timeZone) } : rule),
  }
}

function ReminderForm() {
  return <Form.List name="reminders">{(fields, { add, remove }) => <>
    {fields.map(field => <Flex className="tasks-form-row" key={field.key} align="start" gap={8}>
      <Form.Item name={[field.name, 'id']} hidden><Input /></Form.Item>
      <Form.Item name={[field.name, 'kind']} rules={[{ required: true }]} className="tasks-form-grow">
        <Select aria-label="Тип напоминания" options={[
          { label: 'До срока, мин', value: 'relative' }, { label: 'Дата и время', value: 'absolute' },
        ]} />
      </Form.Item>
      <Form.Item noStyle shouldUpdate>{({ getFieldValue }) => getFieldValue(['reminders', field.name, 'kind']) === 'absolute'
        ? <Form.Item name={[field.name, 'at']} rules={[{ required: true, message: 'Укажите дату и время' }]} className="tasks-form-grow">
          <Input type="datetime-local" step={1} aria-label="Дата и время напоминания" /></Form.Item>
        : <Form.Item name={[field.name, 'minutes']} rules={[{ required: true, message: 'Укажите минуты' }]} className="tasks-form-grow">
          <InputNumber min={0} max={525600} precision={0} aria-label="Минут до срока" /></Form.Item>}</Form.Item>
      <Button type="text" danger aria-label="Удалить напоминание" icon={<DeleteOutlined />} onClick={() => remove(field.name)} />
    </Flex>)}
    <Button icon={<PlusOutlined />} disabled={fields.length >= 20} onClick={() =>
      add({ id: crypto.randomUUID(), kind: 'relative', minutes: 15 })}>Напоминание</Button>
  </>}</Form.List>
}

function RecurrenceForm({ value, onChange }: {
  value?: RecurrenceRule | null; onChange?: (value: RecurrenceRule | null) => void;
}) {
  const enable = (active: boolean) => onChange?.(active
    ? { frequency: 'daily', mode: 'schedule', interval: 1, unit: 'weeks', weekdays: [] } : null)
  const edit = (patch: Partial<RecurrenceRule>) => { if (value) onChange?.({ ...value, ...patch }) }
  return <Flex vertical gap={12}>
    <Checkbox checked={Boolean(value)} onChange={event => enable(event.target.checked)}>Повторять задачу</Checkbox>
    {value && <div className="tasks-fields">
      <Checkbox checked={value.habit ?? false} onChange={event => edit({ habit: event.target.checked })}>Привычка</Checkbox>
      <label>Периодичность<Select value={value.frequency} options={options(frequencyNames)}
        onChange={frequency => edit({ frequency })} /></label>
      <label>Отсчёт<Select value={value.mode} options={[
        { label: 'По расписанию', value: 'schedule' }, { label: 'От завершения', value: 'completion' },
      ]} onChange={mode => edit({ mode })} /></label>
      {value.frequency === 'custom' && <>
        <label>Интервал<InputNumber value={value.interval} min={1} max={365} precision={0}
          onChange={interval => { if (interval !== null) edit({ interval }) }} /></label>
        <label>Единица<Select value={value.unit} options={options(unitNames)} onChange={unit => edit({ unit })} /></label>
        {(value.unit === 'days' || value.unit === 'weeks') &&
          <label>Дни недели<Select value={value.weekdays} mode="multiple" options={weekdayOptions}
            onChange={weekdays => edit({ weekdays })} /></label>}
      </>}
    </div>}
  </Flex>
}

function TaskForm({ task, preferences, context, close, openTask }: {
  task?: Task; preferences: Preferences; context: Omit<TaskCreate, 'title'>; close: () => void; openTask: (id: string) => void;
}) {
  const [form] = Form.useForm<Draft>()
  const [draft] = useState(() => initial(task, context, preferences))
  const [preview, setPreview] = useState(false)
  const [formError, setFormError] = useState<string>()
  const description = Form.useWatch('description', form)
  const mutation = useTaskMutation()
  const { settings, timeZone } = preferences
  const snapshot = useRef(task)
  const baseline = task && editable(task)
  useEffect(() => {
    if (task && snapshot.current && JSON.stringify(editable(task)) === JSON.stringify(editable(snapshot.current))) {
      snapshot.current = task
    }
  }, [task])
  const selectedIds = draft.tagIds ?? []

  function save(values: Draft) {
    setFormError(undefined)
    try {
      // Include values from collapsed sections whether they have been opened or not.
      const input: Draft = { ...draft, ...form.getFieldsValue(true), ...values }
      const reminders: ReminderRule[] = (input.reminders ?? []).map(rule => {
        if (rule.kind === 'relative') return { id: rule.id, kind: rule.kind, minutes: rule.minutes ?? 0 }
        const previous = snapshot.current?.reminders.find(item => item.id === rule.id)
        return { id: rule.id, kind: rule.kind,
          at: dateValue(rule.at, timeZone, previous?.kind === 'absolute' ? previous.at : undefined) ?? '' }
      })
      const recurrence = input.recurrence
      const payload: TaskCreate = {
        ...input, listId: input.listId ?? null, duration: input.duration ?? null,
        startAt: dateValue(input.startAt, timeZone, snapshot.current?.startAt),
        dueAt: dateValue(input.dueAt, timeZone, snapshot.current?.dueAt), reminders,
        allDay: Boolean(input.allDay && input.dueAt?.slice(11, 19) === '00:00:00' && !input.startAt),
        recurrence: recurrence ? {
          ...recurrence, weekdays: recurrence.frequency === 'custom' && ['days', 'weeks'].includes(recurrence.unit)
            ? recurrence.weekdays : [],
        } : null,
      }
      if (task && baseline) {
        const original = editable(snapshot.current ?? task)
        const delta = Object.fromEntries(Object.entries(payload).filter(([key, value]) =>
          JSON.stringify(value) !== JSON.stringify(original[key as keyof TaskCreate])))
        mutation.mutate({ kind: 'update', id: task.id, input: { ...delta, revision: snapshot.current?.revision } }, { onSuccess: close })
      } else mutation.mutate({ kind: 'create', input: payload }, { onSuccess: result => result && openTask(result.id) })
    } catch {
      setFormError('Проверьте даты и время')
    }
  }

  const children = <Flex vertical gap={10}>
    {task?.parentId && <div><Button type="link" onClick={() => openTask(task.parentId!)}>Родительская задача</Button></div>}
    {task?.children.map(child => <Button className="tasks-related" type="link" key={child.id} onClick={() => openTask(child.id)}>
      {terminal(child.statusId) ? '✓ ' : ''}{child.title}
    </Button>)}
    {task ? <QuickAdd context={{ parentId: task.id, listId: settings.lists.some(list => list.id === task.listId && !list.archived) ? task.listId : null }} />
      : <Text type="secondary">Сохраните задачу, чтобы добавить подзадачи.</Text>}
  </Flex>

  return <Form<Draft> form={form} initialValues={draft} layout="vertical" onFinish={save} requiredMark={false}>
    <Form.Item name="title" label="Название" rules={[{ required: true, whitespace: true, message: 'Введите название' }]}>
      <Input maxLength={180} autoFocus={!task} />
    </Form.Item>
    <div className="tasks-fields">
      <Form.Item name="statusId" label="Статус"><Select options={settings.statuses.filter(item => !item.archived || item.id === draft.statusId)
        .map(item => ({ label: item.name, value: item.id }))} /></Form.Item>
      <Form.Item name="priority" label="Приоритет"><Select options={priorityOptions} /></Form.Item>
      <Form.Item name="listId" label="Список"><Select allowClear placeholder="Входящие"
        options={settings.lists.filter(item => !item.archived || item.id === draft.listId).map(item => ({ label: item.name, value: item.id }))} /></Form.Item>
      <Form.Item name="tagIds" label="Теги"><Select mode="multiple" allowClear maxCount={30}
        options={settings.tags.filter(item => !item.archived || selectedIds.includes(item.id)).map(item => ({ label: item.name, value: item.id }))} /></Form.Item>
      <Form.Item name="startAt" label="Начало"><Input type="datetime-local" step={1} /></Form.Item>
      <Form.Item name="dueAt" label="Срок"><Input type="datetime-local" step={1} /></Form.Item>
      <Form.Item name="duration" label="План, мин"><InputNumber min={1} max={525600} precision={0} /></Form.Item>
    </div>
    <Flex align="center" justify="space-between">
      <Text>Описание · Markdown</Text>
      <Button size="small" type="link" onClick={() => setPreview(!preview)}>{preview ? 'Редактировать' : 'Предпросмотр'}</Button>
    </Flex>
    <Form.Item name="description" hidden={preview}><Input.TextArea rows={4} maxLength={12000} aria-label="Описание" /></Form.Item>
    {preview && <Card size="small" className="tasks-preview">
      {description ? <Markdown source={description} /> : <Text type="secondary">Описание пусто</Text>}
    </Card>}
    <Collapse size="small" className="tasks-editor-sections" items={[
      { key: 'checklist', label: 'Чек-лист', children: <Form.List name="checklist">{(fields, { add, remove }) => <>
        {fields.map(field => <Flex key={field.key} gap={8} align="start">
          <Form.Item name={[field.name, 'id']} hidden><Input /></Form.Item>
          <Form.Item name={[field.name, 'done']} valuePropName="checked"><Checkbox aria-label="Пункт выполнен" /></Form.Item>
          <Form.Item name={[field.name, 'title']} className="tasks-form-grow" rules={[{ required: true, whitespace: true, message: 'Введите название' }]}>
            <Input maxLength={80} aria-label="Пункт чек-листа" />
          </Form.Item>
          <Button type="text" danger aria-label="Удалить пункт" icon={<DeleteOutlined />} onClick={() => remove(field.name)} />
        </Flex>)}
        <Button icon={<PlusOutlined />} disabled={fields.length >= 60}
          onClick={() => add({ id: crypto.randomUUID(), title: '', done: false })}>Пункт</Button>
      </>}</Form.List> },
      { key: 'children', label: 'Подзадачи', children },
      { key: 'links', label: 'Ссылки и вложения', children: <>
        <Form.List name="links">{(fields, { add, remove }) => <>
          {fields.map(field => <div key={field.key}>
            <Flex className="tasks-form-row" align="start" gap={8}>
              <Form.Item name={[field.name, 'title']} className="tasks-form-grow" rules={[{ required: true, whitespace: true }]}>
                <Input maxLength={80} placeholder="Название ссылки" aria-label="Название ссылки" /></Form.Item>
              <Form.Item name={[field.name, 'url']} className="tasks-form-grow" rules={[{ required: true, type: 'url', message: 'Введите ссылку HTTP(S)' }]}>
                <Input type="url" maxLength={2048} placeholder="https://" aria-label="Адрес ссылки" /></Form.Item>
              <Button type="text" danger aria-label="Удалить ссылку" icon={<DeleteOutlined />} onClick={() => remove(field.name)} />
            </Flex>
            {task?.links[field.name] && <a href={task.links[field.name].url} target="_blank" rel="noreferrer">Открыть сохранённую ссылку</a>}
          </div>)}
          <Button icon={<PlusOutlined />} disabled={fields.length >= 20} onClick={() => add({ title: '', url: '' })}>Ссылка</Button>
        </>}</Form.List>
        <div className="tasks-settings-actions">{task ? <Files task={task} />
          : <Text type="secondary">Сохраните задачу, чтобы добавить файлы.</Text>}</div>
      </> },
      { key: 'reminders', label: 'Напоминания', children: <ReminderForm /> },
      { key: 'recurrence', label: 'Повторение', children: <Form.Item name="recurrence" noStyle><RecurrenceForm /></Form.Item> },
    ]} />
    {task && <Flex gap={8} wrap className="tasks-settings-actions">
      <Text type="secondary">Создана {dateLabel(task.createdAt, timeZone, true)}</Text>
      <Text type="secondary">Изменена {dateLabel(task.updatedAt, timeZone, true)}</Text>
      {task.completedAt && <Text type="secondary">Завершена {dateLabel(task.completedAt, timeZone, true)}</Text>}
      {task.predecessorId && <Button type="link" onClick={() => openTask(task.predecessorId!)}>Предыдущий экземпляр</Button>}
      {task.successorId && <Button type="link" onClick={() => openTask(task.successorId!)}>Следующий экземпляр</Button>}
    </Flex>}
    {(mutation.error || formError) && <Alert showIcon type="error" title={formError ?? mutation.error?.message} />}
    <Flex className="tasks-editor-footer" gap={8} justify="end">
      <Button onClick={close} disabled={mutation.isPending}>Закрыть</Button>
      <Button type="primary" htmlType="submit" loading={mutation.isPending}>Сохранить</Button>
    </Flex>
  </Form>
}

export function TaskEditor({ id, open, context, preferences, close, openTask }: {
  id: string | null; open: boolean; context: Omit<TaskCreate, 'title'>; preferences: Preferences;
  close: () => void; openTask: (id: string) => void;
}) {
  const screens = Grid.useBreakpoint()
  const displayed = useRef({ id, context })
  if (open) displayed.current = { id, context }
  const selected = displayed.current.id
  const result = useTask(selected)
  return <Drawer open={open} size={screens.md ? 640 : '100%'} destroyOnHidden
    title={selected ? 'Карточка задачи' : 'Новая задача'} onClose={close} rootClassName="tasks-drawer">
    {selected && result.isPending ? <Loading /> : selected && result.error ? <Failure error={result.error} retry={() => void result.refetch()} />
      : <TaskForm key={selected ?? 'new'} task={selected ? result.data : undefined}
        preferences={preferences} context={displayed.current.context} close={close} openTask={openTask} />}
  </Drawer>
}
