import type { Prisma } from '../../../database/generated/client'
import { taskDetails } from '../contracts'
import type { Task, TaskPage, TaskQuery, TaskSettings } from '../contracts'
import { addDays, fromLocal, localDay, monthOf, weekOf } from '../dates'

export const models = ['tasksWriteLock', 'tasksItem', 'tasksReminder', 'tasksAttachment'] as const
export type TasksDb = Pick<Prisma.TransactionClient, typeof models[number]>
const attachmentFields = { id: true, name: true, mime: true, size: true } as const
const relations = {
  children: { select: { id: true, title: true, statusId: true }, orderBy: [{ position: 'asc' }, { id: 'asc' }] },
  attachments: { where: { complete: true }, select: attachmentFields, orderBy: { id: 'asc' } },
} satisfies Prisma.TasksItemInclude
type RecordWithRelations = Prisma.TasksItemGetPayload<{ include: typeof relations }>
const asISO = (date: Date | null) => date?.toISOString() ?? null

function present(record: RecordWithRelations): Task {
  const { id, title, description, statusId, priority, listId, tagIds, duration, parentId,
    predecessorId, successorId, attachments, children, revision, allDay } = record
  return { id, title, description, statusId, priority, listId, tagIds, duration, parentId, predecessorId, successorId,
    revision, attachments, children, allDay, ...taskDetails.parse(record.details),
    startAt: asISO(record.startAt), dueAt: asISO(record.dueAt), completedAt: asISO(record.completedAt),
    archivedAt: asISO(record.archivedAt), createdAt: record.createdAt.toISOString(), updatedAt: record.updatedAt.toISOString(),
  }
}

export class TasksRepository {
  constructor(private readonly db: TasksDb) {}

  // A single-dashboard writer lock serializes hierarchy edits, positions, recurrence and reminder claims.
  lock() { return this.db.tasksWriteLock.upsert({ where: { id: 1 }, create: { id: 1 }, update: { id: 1 } }) }
  record(id: string) { return this.db.tasksItem.findUnique({ where: { id } }) }
  async get(id: string) {
    const record = await this.db.tasksItem.findUnique({ where: { id }, include: relations })
    return record ? present(record) : null
  }

  create(data: Prisma.TasksItemUncheckedCreateInput) { return this.db.tasksItem.create({ data }) }
  edit(id: string, data: Prisma.TasksItemUncheckedUpdateInput) {
    return this.db.tasksItem.update({ where: { id }, data: { ...data, revision: { increment: 1 } } })
  }
  delete(id: string) { return this.db.tasksItem.delete({ where: { id } }) }
  childIds(id: string) {
    return this.db.tasksItem.findMany({ where: { parentId: id }, select: { id: true } })
  }
  scheduled(now: Date) {
    return this.db.tasksItem.findMany({
      where: { nextAt: { lte: now }, archivedAt: null, successorId: null, statusId: { not: 'cancelled' } },
      orderBy: [{ nextAt: 'asc' }, { id: 'asc' }], take: 30, select: { id: true },
    })
  }

  async syncReminders(taskId: string, planned: { taskId: string; ruleId: string; dueAt: Date }[]) {
    await this.db.tasksReminder.deleteMany({
      where: { taskId, deliveredAt: null, ...(planned.length ? { NOT: { OR: planned } } : {}) },
    })
    if (planned.length) await this.db.tasksReminder.createMany({ data: planned, skipDuplicates: true })
  }
  hasDueReminders(now: Date) {
    return this.db.tasksReminder.findFirst({
      where: { deliveredAt: null, dueAt: { lte: now } }, select: { id: true },
    })
  }
  dueReminders(now: Date) {
    return this.db.tasksReminder.findMany({
      where: { deliveredAt: null, dueAt: { lte: now } }, orderBy: [{ dueAt: 'asc' }, { id: 'asc' }], take: 60,
    })
  }
  deliverReminder(id: string, now: Date) {
    return this.db.tasksReminder.update({ where: { id }, data: { deliveredAt: now } })
  }
  unreadReminders(offset: number) {
    return this.db.tasksReminder.findMany({
      where: { deliveredAt: { not: null }, readAt: null }, orderBy: [{ dueAt: 'desc' }, { id: 'asc' }],
      skip: offset, take: 51, include: { task: { select: { title: true } } },
    })
  }
  async readReminder(id: string) {
    const result = await this.db.tasksReminder.updateMany({
      where: { id, deliveredAt: { not: null }, readAt: null }, data: { readAt: new Date() },
    })
    return Boolean(result.count || await this.db.tasksReminder.findFirst({
      where: { id, deliveredAt: { not: null } }, select: { id: true },
    }))
  }

  attachmentCount(taskId: string) { return this.db.tasksAttachment.count({ where: { taskId } }) }
  beginAttachment(taskId: string, file: { name: string; mime: string; size: number }) {
    return this.db.tasksAttachment.create({ data: { taskId, ...file, content: Buffer.alloc(0) }, select: attachmentFields })
  }
  attachment(taskId: string, id: string, complete?: boolean) {
    return this.db.tasksAttachment.findFirst({ where: { id, taskId, complete } })
  }
  appendAttachment(id: string, content: Uint8Array<ArrayBuffer>, complete: boolean) {
    return this.db.tasksAttachment.update({ where: { id }, data: { content, complete } })
  }
  deleteAttachment(id: string) { return this.db.tasksAttachment.delete({ where: { id } }) }
  async copyAttachments(from: string, to: string) {
    const files = await this.db.tasksAttachment.findMany({ where: { taskId: from, complete: true } })
    if (files.length) await this.db.tasksAttachment.createMany({ data: files.map(({ name, mime, size, content }) =>
      ({ taskId: to, name, mime, size, content, complete: true })),
    })
  }
  hasExpiredUploads(cutoff: Date) {
    return this.db.tasksAttachment.findFirst({
      where: { complete: false, updatedAt: { lt: cutoff } }, select: { id: true },
    })
  }
  deleteExpiredUploads(cutoff: Date) {
    return this.db.tasksAttachment.deleteMany({ where: { complete: false, updatedAt: { lt: cutoff } } })
  }

  async tail() {
    const result = await this.db.tasksItem.aggregate({ _max: { position: true } })
    return (result._max.position ?? 0) + 1
  }

  async movePosition(id: string, oldPosition: number, target: number, after: boolean) {
    if (oldPosition === target) return oldPosition
    const position = oldPosition < target ? target - Number(!after) : target + Number(after)
    if (position === oldPosition) return position
    const between = oldPosition < position ? { gt: oldPosition, lte: position } : { gte: position, lt: oldPosition }
    await this.db.tasksItem.updateMany({
      where: { id: { not: id }, position: between },
      data: { position: { increment: oldPosition < position ? -1 : 1 } },
    })
    return position
  }

  async list(query: TaskQuery, settings: TaskSettings, zone: string, now = new Date()): Promise<TaskPage> {
    const { view, q, status, priority, list, tag, from, to, limit, offset } = query
    const today = localDay(now, zone)
    const start = fromLocal(today, zone)
    const tomorrow = fromLocal(addDays(today, 1), zone)
    const conditions: Prisma.TasksItemWhereInput[] = []
    conditions.push({ archivedAt: view === 'archive' ? { not: null } : null })
    if (view === 'completed') conditions.push({ completedAt: { not: null } })
    const active = { statusId: { notIn: ['done', 'cancelled'] } }
    if (view === 'overdue' || (view !== 'completed' && view !== 'archive' && !query.includeCompleted && !settings.showCompleted && !status && !q)) {
      conditions.push(active)
    }
    if (view === 'today') conditions.push({ OR: [
      { dueAt: { gte: start, lt: tomorrow } }, { startAt: { gte: start, lt: tomorrow } },
      { ...active, dueAt: { lt: start } },
    ] })
    if (view === 'upcoming') conditions.push({ OR: [{ startAt: { gte: tomorrow } }, { dueAt: { gte: tomorrow } }] })
    if (view === 'overdue') conditions.push({ OR: [
      { allDay: false, dueAt: { lt: now } }, { allDay: true, dueAt: { lt: start } },
    ] })
    if (view === 'inbox') conditions.push({ listId: null })
    if (view === 'lists' && !list) conditions.push({ listId: { in: settings.lists.filter(item => !item.archived).map(item => item.id) } })
    if (q) {
      const matchingTags = settings.tags.filter(item => item.name.toLowerCase().includes(q.toLowerCase())).map(item => item.id)
      conditions.push({ OR: [
        { title: { contains: q, mode: 'insensitive' } },
        { description: { contains: q, mode: 'insensitive' } },
        { tagIds: { hasSome: matchingTags } },
      ] })
    }
    if (status) conditions.push({ statusId: status })
    if (priority !== undefined) conditions.push({ priority })
    if (list) conditions.push({ listId: list === 'inbox' ? null : list })
    if (tag) conditions.push({ tagIds: { has: tag } })
    if (query.unscheduled) conditions.push({ startAt: null, dueAt: null })
    if (from || to) {
      const bounds = { gte: from ? fromLocal(from, zone) : undefined, lt: to ? fromLocal(addDays(to, 1), zone) : undefined }
      conditions.push({ OR: [{ dueAt: bounds }, query.includeCompleted ? { startAt: bounds } : { dueAt: null, startAt: bounds }] })
    }
    if (query.completedFrom) conditions.push({ completedAt: { gte: fromLocal(query.completedFrom, zone) } })
    const where = { AND: conditions }
    const sort = query.sort ?? (view === 'completed' ? 'updated' : settings.sort)
    const orderBy: Prisma.TasksItemOrderByWithRelationInput[] = []
    if (sort === 'due') orderBy.push({ dueAt: { sort: 'asc', nulls: 'last' } }, { startAt: { sort: 'asc', nulls: 'last' } })
    if (sort === 'priority') orderBy.push({ priority: 'desc' })
    if (sort === 'updated') orderBy.push(view === 'completed' ? { completedAt: 'desc' } : { updatedAt: 'desc' })
    if (sort === 'title') orderBy.push({ title: 'asc' })
    orderBy.push({ position: 'asc' }, { id: 'asc' })
    if (sort === 'status' || sort === 'list' || sort === 'tag') {
      const entries = sort === 'status' ? settings.statuses : sort === 'list' ? settings.lists : settings.tags
      const order = new Map(entries.map((entry, index) => [entry.id, index]))
      const candidates = await this.db.tasksItem.findMany({ where, orderBy, select: { id: true, statusId: true, listId: true, tagIds: true } })
      const rank = (ids: string[]) => Math.min(order.size, ...ids.map(id => order.get(id) ?? order.size))
      const key = (row: typeof candidates[number]) => rank(sort === 'status' ? [row.statusId] : sort === 'list' ? [row.listId ?? ''] : row.tagIds)
      const ids = candidates.sort((a, b) => key(a) - key(b)).slice(offset, offset + limit + 1).map(row => row.id)
      const rows = await this.db.tasksItem.findMany({ where: { id: { in: ids.slice(0, limit) } }, include: relations })
      const byId = new Map(rows.map(row => [row.id, row]))
      return { more: ids.length > limit, tasks: ids.slice(0, limit).flatMap(id => byId.has(id) ? [present(byId.get(id)!)] : []) }
    }
    const rows = await this.db.tasksItem.findMany({ where, include: relations, orderBy, skip: offset, take: limit + 1 })
    return { more: rows.length > limit, tasks: rows.slice(0, limit).map(present) }
  }

  calendarReminders(from: Date, to: Date) {
    return this.db.tasksReminder.findMany({
      where: { dueAt: { gte: from, lt: to }, task: { archivedAt: null, statusId: { notIn: ['done', 'cancelled'] } } },
      select: { id: true, taskId: true, dueAt: true, readAt: true, task: { select: { title: true } } },
      orderBy: [{ dueAt: 'asc' }, { id: 'asc' }],
    })
  }

  forecastSources(to: Date) {
    return this.db.tasksItem.findMany({
      where: { archivedAt: null, statusId: { not: 'cancelled' }, successorId: null, nextAt: { not: null, lt: to },
        occurrenceAt: { lt: to } },
      select: { id: true, title: true, allDay: true, details: true, startAt: true, dueAt: true, occurrenceAt: true, recurrenceAnchorAt: true },
    })
  }

  async statistics(now: Date, zone: string, weekStart: number) {
    const today = localDay(now, zone)
    const count = (day: string) => this.db.tasksItem.count({ where: { completedAt: { gte: fromLocal(day, zone), lte: now } } })
    const [day, week, month] = await Promise.all([count(today), count(weekOf(today, weekStart)), count(monthOf(today))])
    return { day, week, month }
  }
}
