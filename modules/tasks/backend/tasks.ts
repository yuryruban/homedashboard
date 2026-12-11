import { BadRequestException, ConflictException, Injectable, NotFoundException } from '@nestjs/common'
import type { TasksItem } from '../../../database/generated/client'
import { Platform, validate } from '../../../core/backend/platform'
import type { CalendarRange } from '../../../packages/sdk/calendar'
import {
  defaults, emptyDetails, taskCreate, taskDetails, taskId, taskSettings, taskUpdate, tasksService, tasksCreated,
  tasksUpdated, tasksCompleted, tasksDeleted, tasksStatusChanged, tasksReminderDue, terminal,
} from '../contracts'
import type { ForecastTask, TaskCreate, TaskDetails, TaskMove, TaskQuery, TaskSettings, TaskUpdate } from '../contracts'
import { addDays, fromLocal, localDateTime, nextOccurrence, shiftLocal } from '../dates'
import { models, TasksRepository } from './repository'
import type { TasksDb } from './repository'

const id = 'tasks'
const date = (value?: string | null) => value ? new Date(value) : null
function unpack(input: TaskCreate | TaskUpdate) {
  const { checklist, links, reminders, recurrence, external, ...fields } = input
  return { fields, details: { checklist, links, reminders, recurrence, external } }
}
function defined<T extends object>(input: T) {
  return Object.fromEntries(Object.entries(input).filter(([, value]) => value !== undefined)) as Partial<T>
}
function whenDue(rule: TaskDetails['reminders'][number], dueAt: Date | null) {
  return rule.kind === 'absolute' ? new Date(rule.at) : dueAt && new Date(dueAt.getTime() - rule.minutes * 60000)
}

@Injectable()
export class Tasks {
  readonly timeZone = Intl.DateTimeFormat().resolvedOptions().timeZone
  private readonly module
  private readonly repo
  private readonly settings
  private writer: Promise<unknown> = Promise.resolve()

  constructor(readonly platform: Platform) {
    this.module = platform.context(id, models)
    this.repo = new TasksRepository(this.module.db)
    this.settings = this.module.settings(taskSettings, defaults)
  }

  onModuleInit() {
    this.module.provide(tasksService, {
      create: input => this.create(input),
      get: id => this.get(id),
      update: (id, input) => this.update(id, input),
      complete: id => this.update(id, { statusId: 'done' }),
      statistics: () => this.statistics(),
    })
    this.module.job('schedule', 3000, () => this.runSchedule())
  }

  private run<T>(callback: () => Promise<T>) { return this.platform.modules.run(id, callback) }

  read<T>(callback: (repo: TasksRepository) => Promise<T>) {
    return this.run(() => callback(this.repo))
  }

  write<T>(callback: (repo: TasksRepository, tx: TasksDb) => Promise<T>) {
    return this.run(() => this.transaction(callback))
  }

  private transaction<T>(callback: (repo: TasksRepository, tx: TasksDb) => Promise<T>) {
    // Queue before opening a transaction so concurrent writes leave pool capacity for context.settings().
    const operation = this.writer.then(() => this.module.transaction(async tx => {
      const repo = new TasksRepository(tx)
      await repo.lock()
      return callback(repo, tx)
    }))
    this.writer = operation.catch(() => undefined)
    return operation
  }

  preferences() { return this.run(async () => ({ settings: await this.settings.get(), timeZone: this.timeZone })) }
  configure(input: unknown) {
    return this.write(async () => {
      const previous = await this.settings.get()
      const next = validate(taskSettings, input)
      for (const key of ['statuses', 'lists', 'tags'] as const) {
        const incoming = new Set(next[key].map(item => item.id))
        if (previous[key].some(item => !incoming.has(item.id))) {
          throw new BadRequestException('Существующие статусы, списки и теги можно архивировать')
        }
      }
      return { settings: await this.settings.save(next), timeZone: this.timeZone }
    })
  }

  list(query: TaskQuery) { return this.run(async () => this.repo.list(query, await this.settings.get(), this.timeZone)) }
  calendarReminders({ from, to }: CalendarRange) {
    return this.run(async () => (await this.settings.get()).remindersEnabled ?
      this.repo.calendarReminders(fromLocal(from, this.timeZone), fromLocal(addDays(to, 1), this.timeZone)) : [])
  }
  forecast({ from, to }: CalendarRange) {
    return this.run(async () => {
      const start = fromLocal(from, this.timeZone)
      const end = fromLocal(addDays(to, 1), this.timeZone)
      const projected: ForecastTask[] = []
      for (const row of await this.repo.forecastSources(end)) {
        const { recurrence } = taskDetails.parse(row.details)
        const base = row.occurrenceAt
        if (!base || recurrence?.mode !== 'schedule') continue
        const anchor = row.recurrenceAnchorAt ?? base
        for (let next = nextOccurrence(recurrence, base, anchor, this.timeZone); next < end;
          next = nextOccurrence(recurrence, next, anchor, this.timeZone)) {
          const { startAt, dueAt } = this.nextDates(row, base, next)
          if (![startAt, dueAt].some(date => date && date >= start && date < end)) continue
          projected.push({ id: row.id, title: row.title, allDay: row.allDay, habit: Boolean(recurrence.habit),
            occurrence: next.toISOString(), startAt: startAt?.toISOString() ?? null, dueAt: dueAt?.toISOString() ?? null })
        }
      }
      return projected
    })
  }
  statistics() { return this.run(async () => this.repo.statistics(new Date(), this.timeZone, (await this.settings.get()).weekStart)) }
  get(id: string) { return this.run(() => this.getTask(this.repo, validate(taskId, id))) }

  private async getTask(repo: TasksRepository, id: string) {
    const task = await repo.get(id)
    if (!task) throw new NotFoundException('Задача не найдена')
    return task
  }

  private async record(repo: TasksRepository, id: string) {
    const task = await repo.record(id)
    if (!task) throw new NotFoundException('Задача не найдена')
    return task
  }

  private taxonomy(settings: TaskSettings, statusId: string, listId: string | null, tagIds: string[], previous?: TasksItem) {
    if (statusId !== previous?.statusId && !settings.statuses.some(item => item.id === statusId && !item.archived)) {
      throw new BadRequestException('Выберите доступный статус')
    }
    if (listId && listId !== previous?.listId && !settings.lists.some(item => item.id === listId && !item.archived)) {
      throw new BadRequestException('Выберите доступный список')
    }
    if (tagIds.some(id => !previous?.tagIds.includes(id) && !settings.tags.some(item => item.id === id && !item.archived))) {
      throw new BadRequestException('Выберите доступные теги')
    }
  }

  private async checkParent(repo: TasksRepository, parentId: string | null, childId?: string) {
    while (parentId) {
      if (parentId === childId) throw new BadRequestException('Подзадача не может содержать родительскую задачу')
      const parent = await this.record(repo, parentId)
      parentId = parent.parentId
    }
  }

  private checkDates(start: Date | null, due: Date | null) {
    if (start && due && start > due) throw new BadRequestException('Срок выполнения должен быть не раньше начала')
  }

  private event(record: TasksItem) {
    return { id: record.id, at: record.updatedAt.toISOString(), revision: record.revision, statusId: record.statusId }
  }

  private async syncReminders(repo: TasksRepository, record: TasksItem, details: TaskDetails) {
    const planned = (record.archivedAt || terminal(record.statusId) ? [] : details.reminders)
      .flatMap(rule => {
        const dueAt = whenDue(rule, record.dueAt)
        return dueAt ? [{ taskId: record.id, ruleId: rule.id, dueAt }] : []
      })
    await repo.syncReminders(record.id, planned)
  }

  private nextDates(record: Pick<TasksItem, 'startAt' | 'dueAt'>, occurrence: Date, next: Date) {
    const startAt = shiftLocal(record.startAt, occurrence, next, this.timeZone)
    let dueAt = shiftLocal(record.dueAt, occurrence, next, this.timeZone)
    if (!startAt && !dueAt) dueAt = next
    // Completion-based repetition may move the starting clock past the old deadline.
    if (startAt && dueAt && dueAt < startAt) {
      dueAt = new Date(startAt.getTime() + (record.dueAt!.getTime() - record.startAt!.getTime()))
    }
    return { startAt, dueAt }
  }

  private trigger(record: Pick<TasksItem, 'startAt' | 'dueAt'>, details: TaskDetails, occurrence: Date, anchor: Date) {
    if (details.recurrence?.mode !== 'schedule') return null
    const next = nextOccurrence(details.recurrence, occurrence, anchor, this.timeZone)
    const { dueAt } = this.nextDates(record, occurrence, next)
    const times = details.reminders.filter(rule => rule.kind === 'relative').flatMap(rule => {
      const due = whenDue(rule, dueAt)
      return due ? [due.getTime()] : []
    })
    return new Date(Math.min(next.getTime(), ...times))
  }

  private async insert(repo: TasksRepository, tx: TasksDb, input: TaskCreate, settings: TaskSettings, source?: TasksItem) {
    const { fields, details: supplied } = unpack(input)
    const details: TaskDetails = { ...emptyDetails, ...defined(supplied) }
    if (!supplied.reminders && settings.defaultReminderMinutes !== null) {
      details.reminders = [{ id: crypto.randomUUID(), kind: 'relative', minutes: settings.defaultReminderMinutes }]
    }
    const statusId = fields.statusId ?? settings.defaultStatus
    const listId = fields.listId ?? null
    const tagIds = fields.tagIds ?? []
    this.taxonomy(settings, statusId, listId, tagIds, source)
    const parentId = fields.parentId ?? null
    await this.checkParent(repo, parentId)
    const now = new Date()
    const startAt = date(fields.startAt) ?? (details.recurrence?.mode === 'schedule' && !fields.dueAt ? now : null)
    const dueAt = date(fields.dueAt)
    this.checkDates(startAt, dueAt)
    const occurrenceAt = details.recurrence ? startAt ?? dueAt ?? now : null
    const record = await repo.create({
      title: input.title, description: fields.description, statusId, priority: fields.priority ?? settings.defaultPriority,
      listId, tagIds, startAt, dueAt, allDay: fields.allDay, duration: fields.duration, parentId, details,
      occurrenceAt, recurrenceAnchorAt: occurrenceAt,
      nextAt: occurrenceAt && statusId !== 'cancelled' ? this.trigger({ startAt, dueAt }, details, occurrenceAt, occurrenceAt) : null,
      completedAt: statusId === 'done' ? now : null, position: await repo.tail(),
    })
    await this.syncReminders(repo, record, details)
    await this.module.publish(tasksCreated, this.event(record), tx)
    if (record.completedAt) {
      await this.module.publish(tasksCompleted, this.event(record), tx)
      if (details.recurrence?.mode === 'completion') await this.spawn(repo, tx, record, details, settings, now)
    }
    return record
  }

  create(input: unknown) {
    return this.write(async (repo, tx) => {
      const record = await this.insert(repo, tx, validate(taskCreate, input), await this.settings.get())
      return this.getTask(repo, record.id)
    })
  }

  update(id: string, input: unknown) {
    return this.write(async (repo, tx) => {
      const record = await this.record(repo, validate(taskId, id))
      return this.change(repo, tx, record, validate(taskUpdate, input), await this.settings.get())
    })
  }

  private async change(repo: TasksRepository, tx: TasksDb, record: TasksItem, input: TaskUpdate, settings: TaskSettings, position?: number) {
    const { revision, ...changes } = input
    if (revision !== undefined && revision !== record.revision) {
      throw new ConflictException('Задача изменилась. Откройте карточку заново')
    }
    const { fields, details: supplied } = unpack(changes)
    const previousDetails = taskDetails.parse(record.details)
    const details = { ...previousDetails, ...defined(supplied) }
    const statusId = fields.statusId ?? record.statusId
    const listId = fields.listId === undefined ? record.listId : fields.listId
    const tagIds = fields.tagIds ?? record.tagIds
    this.taxonomy(settings, statusId, listId, tagIds, record)
    if (fields.parentId && fields.parentId !== record.parentId) await this.checkParent(repo, fields.parentId, record.id)
    const startAt = fields.startAt === undefined ? record.startAt : date(fields.startAt)
    const dueAt = fields.dueAt === undefined ? record.dueAt : date(fields.dueAt)
    this.checkDates(startAt, dueAt)
    if (Object.keys(fields).length === 0 && Object.keys(defined(supplied)).length === 0 && position === undefined) {
      return this.getTask(repo, record.id)
    }
    if (statusId === record.statusId && Object.keys(fields).length === 1 && fields.statusId && !position &&
        !Object.keys(defined(supplied)).length) return this.getTask(repo, record.id)

    const now = new Date()
    const completed = statusId === 'done' && record.statusId !== 'done'
    const completedAt = statusId === 'done' ? record.completedAt ?? now : null
    const reanchor = JSON.stringify(details.recurrence) !== JSON.stringify(previousDetails.recurrence) ||
      startAt?.getTime() !== record.startAt?.getTime() || dueAt?.getTime() !== record.dueAt?.getTime()
    const occurrenceAt = details.recurrence ? (reanchor ? null : record.occurrenceAt) ?? startAt ?? dueAt ?? now : null
    const anchor = occurrenceAt && ((reanchor ? null : record.recurrenceAnchorAt) ?? occurrenceAt)
    const nextAt = statusId === 'cancelled' || record.successorId || !occurrenceAt || !anchor
      ? null : this.trigger({ startAt, dueAt }, details, occurrenceAt, anchor)
    const result = await repo.edit(record.id, {
      title: fields.title, description: fields.description, statusId, listId, tagIds, startAt, dueAt, details,
      duration: fields.duration, allDay: fields.allDay, priority: fields.priority, parentId: fields.parentId, completedAt, position,
      occurrenceAt, recurrenceAnchorAt: anchor, nextAt,
    })
    await this.syncReminders(repo, result, details)
    await this.module.publish(tasksUpdated, this.event(result), tx)
    if (record.statusId !== result.statusId) {
      await this.module.publish(tasksStatusChanged, { ...this.event(result), previousStatusId: record.statusId }, tx)
    }
    if (completed) {
      await this.module.publish(tasksCompleted, this.event(result), tx)
      if (!result.archivedAt && details.recurrence?.mode === 'completion' && !result.successorId) {
        await this.spawn(repo, tx, result, details, settings, now)
      }
    }
    return this.getTask(repo, record.id)
  }

  move(id: string, move: TaskMove) {
    return this.write(async (repo, tx) => {
      const record = await this.record(repo, id)
      const { statusId, listId, day, targetId, after } = move
      const zone = record.allDay ? this.timeZone : move.zone ?? this.timeZone
      const input: TaskUpdate = defined({ statusId, listId })
      if (day) {
        const original = move.anchor === 'start' ? record.startAt ?? record.dueAt : record.dueAt ?? record.startAt
        if (original) {
          const moved = fromLocal(day + localDateTime(original, zone).slice(10), zone)
          input.startAt = shiftLocal(record.startAt, original, moved, zone)?.toISOString() ?? null
          input.dueAt = shiftLocal(record.dueAt, original, moved, zone)?.toISOString() ?? null
        } else input.dueAt = fromLocal(day + 'T09:00:00', zone).toISOString()
      }
      const target = targetId ? await this.record(repo, targetId) : null
      const position = target ? await repo.movePosition(id, record.position, target.position, after ?? false) : undefined
      return this.change(repo, tx, record, input, await this.settings.get(), position)
    })
  }

  archive(id: string, archived: boolean) {
    return this.write(async (repo, tx) => {
      const record = await this.record(repo, id)
      if (Boolean(record.archivedAt) === archived) return this.getTask(repo, id)
      const result = await repo.edit(id, { archivedAt: archived ? new Date() : null })
      const details = taskDetails.parse(result.details)
      await this.syncReminders(repo, result, details)
      await this.module.publish(tasksUpdated, this.event(result), tx)
      if (!archived && result.completedAt && !result.successorId && details.recurrence?.mode === 'completion') {
        await this.spawn(repo, tx, result, details, await this.settings.get(), result.completedAt)
      }
      return this.getTask(repo, id)
    })
  }

  duplicate(id: string) {
    return this.write(async (repo, tx) => {
      const source = await this.record(repo, id)
      const settings = await this.settings.get()
      const details = taskDetails.parse(source.details)
      const result = await this.insert(repo, tx, {
        title: source.title, description: source.description, priority: source.priority, listId: source.listId,
        tagIds: source.tagIds, startAt: source.startAt?.toISOString(), dueAt: source.dueAt?.toISOString(),
        duration: source.duration, allDay: source.allDay, parentId: source.parentId, ...details,
        checklist: details.checklist.map(item => ({ ...item, done: false })),
      }, settings, source)
      await repo.copyAttachments(id, result.id)
      return this.getTask(repo, result.id)
    })
  }

  delete(id: string) {
    return this.write(async (repo, tx) => {
      const previous = await this.record(repo, id)
      const children = await repo.childIds(id)
      for (const child of children) {
        const detached = await repo.edit(child.id, { parentId: null })
        await this.module.publish(tasksUpdated, this.event(detached), tx)
      }
      await repo.delete(id)
      await this.module.publish(tasksDeleted, { ...this.event(previous), at: new Date().toISOString() }, tx)
    })
  }

  async attachmentChanged(repo: TasksRepository, taskId: string, tx: TasksDb) {
    const record = await repo.edit(taskId, {})
    await this.module.publish(tasksUpdated, this.event(record), tx)
  }

  private async spawn(repo: TasksRepository, tx: TasksDb, record: TasksItem, details: TaskDetails, settings: TaskSettings, completedAt?: Date) {
    const { recurrence } = details
    const occurrence = record.occurrenceAt
    if (!recurrence || !occurrence || record.successorId) return
    const anchor = completedAt ?? record.recurrenceAnchorAt ?? occurrence
    const next = nextOccurrence(recurrence, completedAt ?? occurrence, anchor, this.timeZone)
    const dates = this.nextDates(record, occurrence, next)
    const newDetails = {
      ...details, checklist: details.checklist.map(item => ({ ...item, done: false })),
      reminders: details.reminders.filter(rule => rule.kind === 'relative'),
    }
    const successor = await repo.create({
      title: record.title, description: record.description, statusId: settings.defaultStatus,
      listId: record.listId, tagIds: record.tagIds, priority: record.priority, duration: record.duration,
      parentId: record.parentId, allDay: record.allDay, details: newDetails, predecessorId: record.id,
      ...dates, recurrenceAnchorAt: anchor, occurrenceAt: next, nextAt: this.trigger(dates, newDetails, next, anchor),
      position: await repo.tail(),
    })
    const previous = await repo.edit(record.id, { successorId: successor.id, nextAt: null })
    await this.syncReminders(repo, successor, newDetails)
    await this.module.publish(tasksCreated, this.event(successor), tx)
    await this.module.publish(tasksUpdated, this.event(previous), tx)
  }

  private async runSchedule() {
    const now = new Date()
    const scheduled = await this.repo.scheduled(now)
    for (const { id } of scheduled) {
      await this.transaction(async (repo, tx) => {
        const record = await repo.record(id)
        if (!record?.nextAt || record.nextAt > now || record.archivedAt || record.successorId || record.statusId === 'cancelled') return
        await this.spawn(repo, tx, record, taskDetails.parse(record.details), await this.settings.get())
      })
    }
    const cutoff = new Date(now.getTime() - 3600000)
    const [due, abandoned] = await Promise.all([
      this.repo.hasDueReminders(now), this.repo.hasExpiredUploads(cutoff),
    ])
    if (!due && !abandoned) return
    await this.transaction(async (repo, tx) => {
      if (abandoned) await repo.deleteExpiredUploads(cutoff)
      if (!due || !(await this.settings.get()).remindersEnabled) return
      for (const reminder of await repo.dueReminders(now)) {
        await repo.deliverReminder(reminder.id, now)
        await this.module.publish(tasksReminderDue, { id: reminder.id, taskId: reminder.taskId, dueAt: reminder.dueAt.toISOString() }, tx)
      }
    })
  }

  reminders(offset: number) {
    return this.run(async () => {
      const rows = await this.repo.unreadReminders(offset)
      return { reminders: rows.slice(0, 50).map(row => ({
        id: row.id, taskId: row.taskId, title: row.task.title, readAt: null,
        dueAt: row.dueAt.toISOString(), deliveredAt: row.deliveredAt!.toISOString(),
      })), more: rows.length > 50 }
    })
  }

  readReminder(id: string) {
    return this.run(async () => {
      if (!await this.repo.readReminder(id)) {
        throw new NotFoundException('Напоминание не найдено')
      }
    })
  }
}
