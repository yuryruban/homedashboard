import { Body, Controller, Delete, Get, HttpCode, Injectable, NotFoundException, Param, Post, Put, Query } from '@nestjs/common'
import { ApiBody, ApiCookieAuth, ApiQuery, ApiTags } from '@nestjs/swagger'
import { z } from 'zod'
import { Prisma } from '../../../database/generated/client'
import { Platform, validate } from '../../../core/backend/platform'
import type { ModuleBackend } from '../../../core/backend/platform'
import { calendarRange } from '../../../packages/sdk/calendar'
import type { CalendarRange } from '../../../packages/sdk/calendar'
import { noteChanged, noteInput, noteSettings, notesService } from '../contracts'
import type { NoteInput } from '../contracts'
import { NotesRepository } from './repository'

const id = 'example'
const listing = z.strictObject({
  limit: z.string().regex(/^\d+$/).transform(Number).pipe(z.number().int().min(1).max(100)).default(100),
  offset: z.string().regex(/^\d+$/).transform(Number).pipe(z.number().int().min(0).max(2147483647)).default(0),
  q: z.string().trim().min(2).max(120).optional(),
})
const bodySchema = { type: 'object', required: ['title', 'body'], properties: {
  title: { type: 'string', maxLength: 120 }, body: { type: 'string', maxLength: 5000 }, calendarDay: { type: 'string', format: 'date', nullable: true },
} }

@Injectable()
class Notes {
  private readonly module
  private readonly repo
  private readonly settings

  constructor(readonly platform: Platform) {
    this.module = platform.context(id, ['exampleNote', 'exampleChange'])
    this.repo = new NotesRepository(this.module.db)
    this.settings = this.module.settings(noteSettings, { recentLimit: 3 })
  }

  onModuleInit() {
    this.module.provide(notesService, { count: () => this.repo.count() })
    this.module.subscribe('last-change', noteChanged, async (payload, tx, eventId) => {
      // The projection and its delivery marker commit in the same transaction.
      await tx.exampleChange.upsert({ where: { id: eventId },
        create: { id: eventId, operation: payload.operation, noteId: payload.id }, update: {} })
    })
  }

  list({ limit, offset, q }: z.infer<typeof listing>) {
    return this.platform.modules.run(id, () => this.repo.list(limit, offset, q))
  }
  calendar(range: CalendarRange) { return this.platform.modules.run(id, () => this.repo.calendar(range)) }

  get(noteId: string) {
    return this.platform.modules.run(id, async () => {
      const result = await this.repo.get(noteId)
      if (!result) throw new NotFoundException('Заметка не найдена')
      return result
    })
  }

  overview() {
    return this.platform.modules.run(id, async () => {
      const [count, { recentLimit }] = await Promise.all([
        this.module.use(notesService, service => service.count()), this.settings.get(),
      ])
      return { count: count ?? 0, notes: await this.repo.list(recentLimit) }
    })
  }

  preferences() { return this.platform.modules.run(id, () => this.settings.get()) }
  configure(input: unknown) { return this.platform.modules.run(id, () => this.settings.save(input)) }

  mutate(operation: 'created', input: NoteInput): Promise<unknown>
  mutate(operation: 'updated', input: NoteInput, noteId: string): Promise<unknown>
  mutate(operation: 'deleted', input: undefined, noteId: string): Promise<unknown>
  mutate(operation: 'created' | 'updated' | 'deleted', input?: NoteInput, noteId?: string) {
    return this.platform.modules.run(id, async () => {
      try {
        return await this.module.transaction(async tx => {
          const repo = new NotesRepository(tx)
          const record = operation === 'created' ? await repo.create(input!)
            : operation === 'updated' ? await repo.update(noteId!, input!) : await repo.delete(noteId!)
          await this.module.publish(noteChanged, { id: record.id, operation }, tx)
          return record
        })
      } catch (error) {
        if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2025') throw new NotFoundException('Заметка не найдена')
        throw error
      }
    })
  }
}

@ApiTags('example')
@ApiCookieAuth('session')
@Controller('modules/example/notes')
class NotesController {
  constructor(private readonly notes: Notes) {}
  @Get()
  @ApiQuery({ name: 'limit', type: 'number', required: false })
  @ApiQuery({ name: 'offset', type: 'number', required: false })
  @ApiQuery({ name: 'q', type: 'string', required: false })
  list(@Query() query: unknown) { return this.notes.list(validate(listing, query)) }
  @Get('overview') overview() { return this.notes.overview() }
  @Get('calendar') calendar(@Query() query: unknown) { return this.notes.calendar(validate(calendarRange, query)) }
  @Get('preferences') preferences() { return this.notes.preferences() }
  @Put('preferences')
  @ApiBody({ schema: { type: 'object', required: ['recentLimit'], properties: { recentLimit: { type: 'integer', minimum: 1, maximum: 10 } } } })
  configure(@Body() body: unknown) { return this.notes.configure(body) }
  @Get(':id') get(@Param('id') id: string) { return this.notes.get(validate(z.uuid(), id)) }
  @Post()
  @ApiBody({ schema: bodySchema })
  create(@Body() body: unknown) { return this.notes.mutate('created', validate(noteInput, body)) }
  @Put(':id')
  @ApiBody({ schema: bodySchema })
  update(@Param('id') id: string, @Body() body: unknown) {
    return this.notes.mutate('updated', validate(noteInput, body), validate(z.uuid(), id))
  }
  @Delete(':id')
  @HttpCode(204)
  async delete(@Param('id') id: string) { await this.notes.mutate('deleted', undefined, validate(z.uuid(), id)) }
}

export const backend: ModuleBackend = { controllers: [NotesController], providers: [Notes] }
