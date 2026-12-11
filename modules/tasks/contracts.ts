import { z } from 'zod'
import { defineService, icons, moduleId } from '../../packages/sdk'
import type { EventContract } from '../../packages/sdk'
import { standardStatuses, terminal, views } from './constants'
export { standardStatuses, terminal, views } from './constants'

export const taskId = z.uuid()
export const instant = z.iso.datetime({ offset: true })
export const priority = z.number().int().min(0).max(4)
export const modes = ['list', 'board', 'calendar'] as const
export const groups = ['none', 'status', 'date', 'priority', 'list', 'tag'] as const
export const sorts = ['manual', 'due', 'priority', 'status', 'list', 'tag', 'updated', 'title'] as const
export const weekdays = z.number().int().min(0).max(6)
export const statusId = z.union([z.enum(standardStatuses), taskId])
export const listId = taskId
const label = z.string().trim().min(1).max(80)
const icon = z.enum(icons)
const color = z.string().regex(/^#[a-f0-9]{6}$/i)
const taxonomy = { name: label, color, archived: z.boolean() }
export const taskStatus = z.strictObject({ ...taxonomy, id: statusId })
export const taskList = z.strictObject({ ...taxonomy, id: listId, icon })
export const taskTag = z.strictObject({ ...taxonomy, id: taskId })

function unique<T extends { id: string }>(values: T[]) {
  return new Set(values.map(value => value.id)).size === values.length
}

export const taskSettings = z.strictObject({
  statuses: z.array(taskStatus).min(5).max(40).refine(unique),
  lists: z.array(taskList).max(100).refine(unique),
  tags: z.array(taskTag).max(100).refine(unique),
  defaultStatus: statusId,
  defaultPriority: priority,
  defaultView: z.enum(views),
  defaultMode: z.enum(modes),
  showCompleted: z.boolean(),
  remindersEnabled: z.boolean(),
  defaultReminderMinutes: z.number().int().min(0).max(525600).nullable(),
  weekStart: weekdays,
  sort: z.enum(sorts),
  group: z.enum(groups),
}).refine(value => standardStatuses.every(id => value.statuses.some(status => status.id === id && !status.archived)),
  { path: ['statuses'], message: 'Стандартные статусы должны оставаться доступными' })
  .refine(value => !terminal(value.defaultStatus) && value.statuses.some(status => status.id === value.defaultStatus && !status.archived),
    { path: ['defaultStatus'], message: 'Выберите активный статус по умолчанию' })

export type TaskSettings = z.infer<typeof taskSettings>
export const defaults: TaskSettings = {
  statuses: [
    { id: 'todo', name: 'К выполнению', color: '#637083', archived: false },
    { id: 'doing', name: 'В процессе', color: '#3466c7', archived: false },
    { id: 'waiting', name: 'В ожидании', color: '#b87418', archived: false },
    { id: 'done', name: 'Выполнено', color: '#278054', archived: false },
    { id: 'cancelled', name: 'Отменено', color: '#99545f', archived: false },
  ],
  lists: [], tags: [], defaultStatus: 'todo', defaultPriority: 0, defaultView: 'inbox', defaultMode: 'list',
  showCompleted: false, remindersEnabled: true, defaultReminderMinutes: null, weekStart: 1, sort: 'manual', group: 'none',
}

export const repeatFrequencies = ['daily', 'workdays', 'weekly', 'monthly', 'yearly', 'custom'] as const
export const recurrenceRule = z.strictObject({
  frequency: z.enum(repeatFrequencies),
  mode: z.enum(['schedule', 'completion']),
  interval: z.number().int().min(1).max(365).default(1),
  unit: z.enum(['days', 'weeks', 'months', 'years']).default('days'),
  weekdays: z.array(weekdays).max(7).default([]),
  habit: z.boolean().optional(),
}).refine(value => new Set(value.weekdays).size === value.weekdays.length, { path: ['weekdays'] })
  .refine(value => value.frequency !== 'custom' || !value.weekdays.length || value.unit === 'days' || value.unit === 'weeks',
    { path: ['unit'], message: 'Дни недели можно задать для интервала в днях или неделях' })

export const reminderRule = z.discriminatedUnion('kind', [
  z.strictObject({ id: taskId, kind: z.literal('absolute'), at: instant }),
  z.strictObject({ id: taskId, kind: z.literal('relative'), minutes: z.number().int().min(0).max(525600) }),
])
export const externalEntity = z.strictObject({
  module: moduleId, type: z.string().min(1).max(60).regex(/^[a-z][a-z0-9_-]*$/),
  id: z.string().trim().min(1).max(180),
})
const link = z.strictObject({
  title: label,
  url: z.url({ protocol: /^https?$/ }).max(2048).refine(value => {
    try { const url = new URL(value); return !url.username && !url.password }
    catch { return false }
  }),
})
export const taskDetails = z.strictObject({
  checklist: z.array(z.strictObject({ id: taskId, title: label, done: z.boolean() })).max(60).refine(unique),
  links: z.array(link).max(20),
  reminders: z.array(reminderRule).max(20).refine(unique),
  recurrence: recurrenceRule.nullable(),
  external: z.array(externalEntity).max(30),
})
export type TaskDetails = z.infer<typeof taskDetails>
export type ReminderRule = z.infer<typeof reminderRule>
export type RecurrenceRule = z.infer<typeof recurrenceRule>
export const emptyDetails: TaskDetails = { checklist: [], links: [], reminders: [], recurrence: null, external: [] }

const taskFields = z.strictObject({
  title: z.string().trim().min(1).max(180),
  description: z.string().max(12000),
  statusId,
  priority,
  listId: listId.nullable(),
  tagIds: z.array(taskId).max(30).refine(ids => new Set(ids).size === ids.length),
  startAt: instant.nullable(),
  dueAt: instant.nullable(),
  allDay: z.boolean(),
  duration: z.number().int().min(1).max(525600).nullable(),
  parentId: taskId.nullable(),
  ...taskDetails.shape,
})
export const taskCreate = taskFields.partial().required({ title: true })
export const taskUpdate = taskFields.partial().extend({ revision: z.number().int().positive().optional() })
export const taskMove = z.strictObject({
  statusId: statusId.optional(),
  listId: listId.nullable().optional(),
  day: z.iso.date().optional(),
  anchor: z.enum(['start', 'due']).optional(),
  zone: z.string().min(1).max(100).refine(value => {
    try { new Intl.DateTimeFormat('ru', { timeZone: value }); return true } catch { return false }
  }).optional(),
  targetId: taskId.optional(),
  after: z.boolean().optional(),
}).refine(value => value.statusId !== undefined || value.listId !== undefined || value.day !== undefined || value.targetId !== undefined)
export type TaskCreate = z.infer<typeof taskCreate>
export type TaskUpdate = z.infer<typeof taskUpdate>
export type TaskMove = z.infer<typeof taskMove>
export type Attachment = { id: string; name: string; mime: string; size: number }
export type Task = z.infer<typeof taskFields> & {
  id: string; revision: number; createdAt: string; updatedAt: string; completedAt: string | null;
  archivedAt: string | null; predecessorId: string | null; successorId: string | null;
  attachments: Attachment[]; children: { id: string; title: string; statusId: string }[];
}

export const taskQuery = z.strictObject({
  view: z.enum([...views, 'overdue']).default('all'),
  q: z.string().trim().max(180).optional(),
  status: statusId.optional(),
  priority: z.coerce.number().pipe(priority).optional(),
  list: z.union([listId, z.literal('inbox')]).optional(),
  tag: taskId.optional(),
  sort: z.enum(sorts).optional(),
  unscheduled: z.literal('true').optional(),
  includeCompleted: z.literal('true').optional(),
  completedFrom: z.iso.date().optional(),
  from: z.iso.date().optional(),
  to: z.iso.date().optional(),
  limit: z.coerce.number().int().min(1).max(100).default(60),
  offset: z.coerce.number().int().min(0).max(2147483647).default(0),
})
export type TaskQuery = z.infer<typeof taskQuery>
export type TaskPage = { tasks: Task[]; more: boolean }
export type TaskStatistics = { day: number; week: number; month: number }
export type TaskReminder = { id: string; taskId: string; title: string; dueAt: string; deliveredAt: string; readAt: string | null }
export type ForecastTask = Pick<Task, 'id' | 'title' | 'startAt' | 'dueAt' | 'allDay'> & { occurrence: string; habit: boolean }
export type Preferences = { settings: TaskSettings; timeZone: string }

export const tasksService = defineService<{
  create(input: TaskCreate): Promise<Task>
  get(id: string): Promise<Task>
  update(id: string, input: TaskUpdate): Promise<Task>
  complete(id: string): Promise<Task>
  statistics(): Promise<TaskStatistics>
}>('tasks.tasks', 1)

const stateChange = z.strictObject({ id: taskId, revision: z.number().int().positive(), at: instant, statusId })
function event<T>(name: string, payload: z.ZodType<T>): EventContract<T> {
  return { name: `tasks.${name}`, version: 1, payload }
}

export const tasksCreated = event('created', stateChange)
export const tasksUpdated = event('updated', stateChange)
export const tasksCompleted = event('completed', stateChange)
export const tasksDeleted = event('deleted', stateChange)
export const tasksStatusChanged = event('status_changed', stateChange.extend({ previousStatusId: statusId }))
export const tasksReminderDue = event('reminder_due', z.strictObject({ id: taskId, taskId, dueAt: instant }))
