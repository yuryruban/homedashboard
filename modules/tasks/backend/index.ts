import { Body, Controller, Delete, Get, HttpCode, Param, Post, Put, Query } from '@nestjs/common'
import { ApiBody, ApiCookieAuth, ApiQuery, ApiTags } from '@nestjs/swagger'
import type { ApiBodyOptions } from '@nestjs/swagger'
import { z } from 'zod'
import { validate } from '../../../core/backend/platform'
import type { ModuleBackend } from '../../../core/backend/platform'
import { calendarRange } from '../../../packages/sdk/calendar'
import { taskCreate, taskId, taskMove, taskQuery, taskSettings, taskUpdate } from '../contracts'
import { Attachments, chunkInput, uploadInput } from './attachments'
import { Tasks } from './tasks'

const id = (value: string) => validate(taskId, value)
const archive = z.strictObject({ archived: z.boolean() })
const offsetInput = z.coerce.number().int().min(0).max(2147483647).default(0)
const jsonBody = (input: z.ZodType) => {
  const { $schema, ...schema } = z.toJSONSchema(input, { io: 'input' })
  return ApiBody({ schema: schema as Extract<ApiBodyOptions, { schema: unknown }>['schema'] })
}

@ApiTags('tasks')
@ApiCookieAuth('session')
@Controller('modules/tasks')
class TasksController {
  constructor(private readonly tasks: Tasks, private readonly files: Attachments) {}

  @Get()
  @ApiQuery({ name: 'view', required: false, type: String })
  @ApiQuery({ name: 'q', required: false, type: String })
  @ApiQuery({ name: 'status', required: false, type: String })
  @ApiQuery({ name: 'list', required: false, type: String })
  @ApiQuery({ name: 'tag', required: false, type: String })
  @ApiQuery({ name: 'priority', required: false, type: Number })
  @ApiQuery({ name: 'from', required: false, type: String })
  @ApiQuery({ name: 'to', required: false, type: String })
  @ApiQuery({ name: 'sort', required: false, type: String })
  @ApiQuery({ name: 'unscheduled', required: false, enum: ['true'] })
  @ApiQuery({ name: 'includeCompleted', required: false, enum: ['true'] })
  @ApiQuery({ name: 'completedFrom', required: false, type: String })
  @ApiQuery({ name: 'limit', required: false, type: Number })
  @ApiQuery({ name: 'offset', required: false, type: Number })
  list(@Query() query: unknown) { return this.tasks.list(validate(taskQuery, query)) }
  @Post()
  @jsonBody(taskCreate)
  create(@Body() body: unknown) { return this.tasks.create(body) }

  @Get('preferences') preferences() { return this.tasks.preferences() }
  @Put('preferences')
  @jsonBody(taskSettings)
  configure(@Body() body: unknown) { return this.tasks.configure(body) }

  @Get('statistics') statistics() { return this.tasks.statistics() }
  @Get('calendar-reminders') calendarReminders(@Query() query: unknown) {
    return this.tasks.calendarReminders(validate(calendarRange, query))
  }
  @Get('forecast') forecast(@Query() query: unknown) { return this.tasks.forecast(validate(calendarRange, query)) }
  @Get('reminders') reminders(@Query('offset') offset: unknown) { return this.tasks.reminders(validate(offsetInput, offset)) }
  @Put('reminders/:id/read')
  @HttpCode(204)
  readReminder(@Param('id') value: string) { return this.tasks.readReminder(id(value)) }

  @Get(':id') get(@Param('id') value: string) { return this.tasks.get(value) }
  @Put(':id')
  @jsonBody(taskUpdate)
  update(@Param('id') value: string, @Body() body: unknown) { return this.tasks.update(value, body) }
  @Delete(':id')
  @HttpCode(204)
  delete(@Param('id') value: string) { return this.tasks.delete(id(value)) }

  @Put(':id/complete')
  complete(@Param('id') value: string) { return this.tasks.update(value, { statusId: 'done' }) }
  @Post(':id/duplicate')
  duplicate(@Param('id') value: string) { return this.tasks.duplicate(id(value)) }
  @Put(':id/archive')
  @jsonBody(archive)
  archive(@Param('id') value: string, @Body() body: unknown) {
    return this.tasks.archive(id(value), validate(archive, body).archived)
  }
  @Put(':id/move')
  @jsonBody(taskMove)
  move(@Param('id') value: string, @Body() body: unknown) {
    return this.tasks.move(id(value), validate(taskMove, body))
  }

  @Post(':id/attachments')
  @jsonBody(uploadInput)
  startUpload(@Param('id') value: string, @Body() body: unknown) {
    return this.files.start(id(value), validate(uploadInput, body))
  }
  @Put(':id/attachments/:file')
  @jsonBody(chunkInput)
  upload(@Param('id') value: string, @Param('file') file: string, @Body() body: unknown) {
    return this.files.chunk(id(value), id(file), validate(chunkInput, body))
  }
  @Get(':id/attachments/:file')
  download(@Param('id') value: string, @Param('file') file: string) {
    return this.files.get(id(value), id(file))
  }
  @Delete(':id/attachments/:file')
  @HttpCode(204)
  removeFile(@Param('id') value: string, @Param('file') file: string) {
    return this.files.delete(id(value), id(file))
  }
}

export const backend: ModuleBackend = { providers: [Tasks, Attachments], controllers: [TasksController] }
