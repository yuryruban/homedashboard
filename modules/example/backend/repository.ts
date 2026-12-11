import type { Prisma } from '../../../database/generated/client'
import type { NoteInput } from '../contracts'
import type { CalendarRange } from '../../../packages/sdk/calendar'

export class NotesRepository {
  constructor(private readonly db: Pick<Prisma.TransactionClient, 'exampleNote'>) {}

  list(limit = 100, offset = 0, query?: string) {
    return this.db.exampleNote.findMany({
      orderBy: [{ updatedAt: 'desc' }, { id: 'asc' }], take: limit, skip: offset,
      where: query ? { OR: [
        { title: { contains: query, mode: 'insensitive' } },
        { body: { contains: query, mode: 'insensitive' } },
      ] } : undefined,
    })
  }
  get(id: string) { return this.db.exampleNote.findUnique({ where: { id } }) }
  calendar({ from, to }: CalendarRange) {
    return this.db.exampleNote.findMany({
      where: { calendarDay: { gte: from, lte: to } }, orderBy: [{ calendarDay: 'asc' }, { id: 'asc' }],
      select: { id: true, title: true, calendarDay: true },
    })
  }
  count() { return this.db.exampleNote.count() }
  create(data: NoteInput) { return this.db.exampleNote.create({ data }) }
  update(id: string, data: NoteInput) { return this.db.exampleNote.update({ where: { id }, data }) }
  delete(id: string) { return this.db.exampleNote.delete({ where: { id } }) }
}
