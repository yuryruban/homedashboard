import { BadRequestException, Body, ConflictException, Controller, Delete, Get, Injectable, Param, Post, Put, Query } from '@nestjs/common'
import { ApiCookieAuth, ApiTags } from '@nestjs/swagger'
import { z } from 'zod'
import { Platform, validate } from '../../../core/backend/platform'
import type { ModuleBackend } from '../../../core/backend/platform'
import { calendarRange } from '../../../packages/sdk/calendar'
import { backup, defaults, exercise, exercisePreferences, id, identifier, measurement, settings, template, templatePreferences, workout, workoutCompleted } from '../contracts'
import type { Backup, Exercise, Settings, Template, Workout } from '../contracts'
import { addDays, fromLocal, localDate, records, startWeek } from '../calculations'
import { Repository, exerciseKey, models, translate } from './repository'
import { seed } from './seed'
import { enrichExercise } from './catalog-data'
import { licensedImage } from './exercise-image'

const minute = 60_000
const chunk = z.strictObject({ position: z.number().int().nonnegative().max(2_147_483_647), content: z.string().max(3500) })
const transport = z.object({ upload: identifier, parts: z.number().int().positive().max(2_147_483_647) })
  .strict()
const planSeries = z.strictObject({ base: workout, ids: z.array(identifier), everyDays: z.number().int().min(1).max(365) })
const weeklySeries = z.strictObject({ base: workout, seriesId: identifier, days: z.array(z.iso.date()).min(1).max(3660),
  time: z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/), timeZone: settings.shape.timeZone, createTemplate: z.boolean() })
const seriesChange = z.strictObject({ anchor: identifier, scope: z.enum(['future', 'all']), action: z.enum(['cancel', 'move', 'edit']),
  date: z.iso.date().optional(), name: z.string().trim().min(1).max(160).optional() })
const exerciseIds = z.array(identifier).min(1).refine(ids => new Set(ids).size === ids.length)
const exerciseBatch = z.discriminatedUnion('action', [
  z.strictObject({ action: z.literal('update'), ids: exerciseIds, changes: exercisePreferences }),
  z.strictObject({ action: z.literal('delete'), ids: exerciseIds }),
  z.strictObject({ action: z.literal('order'), ids: exerciseIds }),
])

function interval(day: string, since: string, frequency: number) {
  return Math.floor((Date.parse(day) - Date.parse(since)) / (frequency * 86_400_000))
}

function comparable(value: Workout) {
  return JSON.stringify(workout.parse({ ...value, revision: 0, writeToken: undefined,
    startsAt: new Date(value.startsAt).toISOString(), endsAt: new Date(value.endsAt).toISOString(),
    results: [...value.results].sort((a, b) => a.itemId.localeCompare(b.itemId)),
  }))
}

@Injectable()
class Training {
  readonly context
  readonly repo
  readonly preferences
  private seeded?: Promise<number>

  constructor(readonly platform: Platform) {
    this.context = platform.context(id, models)
    this.repo = new Repository(this.context.db)
    this.preferences = this.context.settings<Settings>(settings, defaults)
  }
  onModuleInit() {
    this.context.job('reminders', minute, () => this.reminders())
    this.context.subscribe('record-notice', workoutCompleted, async (event, tx, eventId) => {
      if (event.notify && event.records.length)
        await new Repository(tx).notice('record:' + eventId, 'Новые рекорды · ' + event.records.join(', '))
    })
  }
  run<T>(action: () => Promise<T>) {
    return this.platform.modules.run(id, async () => {
      try { return await action() } catch (error) { return translate(error) }
    })
  }
  async catalog() {
    this.seeded ??= this.repo.importExercises(seed).catch(error => { this.seeded = undefined; throw error })
    await this.seeded
    return this.repo.exercises()
  }
  async unwrap(dto: unknown) {
    const pointer = transport.safeParse(dto)
    if (!pointer.success) return dto
    const rows = await this.context.db.traningUpload.findMany({
      where: { id: pointer.data.upload }, orderBy: { position: 'asc' },
    })
    if (rows.length !== pointer.data.parts || rows.some((row, index) => row.position !== index))
      throw new BadRequestException('Загрузка не завершена')
    try { return JSON.parse(rows.map(row => row.content).join('')) as unknown }
    catch { throw new BadRequestException('Некорректный JSON') }
  }
  body<T>(dto: unknown, action: (input: unknown) => Promise<T>) {
    return this.run(async () => {
      const value = await action(await this.unwrap(dto))
      const pointer = transport.safeParse(dto)
      if (pointer.success) await this.context.db.traningUpload.deleteMany({ where: { id: pointer.data.upload } })
      return value
    })
  }
  async upload(id: string, data: z.infer<typeof chunk>) {
    await this.context.db.traningUpload.upsert({
      where: { id_position: { id, position: data.position } },
      create: { id, ...data }, update: { content: data.content },
    })
    return { saved: true }
  }
  async saveWorkout(input: Workout) {
    const prefs = await this.preferences.get()
    return this.context.transaction(async tx => {
      const repo = new Repository(tx)
      let previous: Workout | undefined
      if (input.revision > 0) {
        previous = await repo.getWorkout(input.id)
        if (previous.revision === input.revision + 1 && comparable(previous) === comparable(input))
          return { workout: previous, records: [] }
      } else {
        const existing = await tx.traningWorkout.findUnique({ where: { id: input.id } })
        if (existing) {
          const saved = await repo.getWorkout(input.id)
          if (comparable(saved) === comparable(input)) return { workout: saved, records: [] }
          throw new ConflictException('Тренировка с этим идентификатором уже существует')
        }
      }
      const saved = await repo.saveWorkout({ ...input, quickStart: previous ? previous.quickStart : input.quickStart,
        templateId: previous?.quickStart ? previous.templateId : input.templateId,
        writeToken: input.writeToken === previous?.writeToken ? undefined : input.writeToken })
      if (saved.quickStart === 'new' && saved.templateId === saved.id && (!previous || previous.status === 'active')) {
        const existing = await tx.traningTemplate.findUnique({ where: { id: saved.id } })
        // A user can delete a template independently of its workout.
        if (!previous || existing) {
          const templateItems = (value: Workout) => value.items.map(item => {
            const result = value.results.find(row => row.itemId === item.id)
            const { workingWeight, plannedSets, plannedReps } = result ?? {}
            return { ...item, plan: { ...item.plan,
              ...(workingWeight !== undefined ? { weight: workingWeight ?? undefined } : {}),
              sets: plannedSets ?? item.plan.sets, reps: plannedReps ?? item.plan.reps,
              restSeconds: result?.metrics.restSeconds ?? item.plan.restSeconds,
            } }
          })
          const items = templateItems(saved)
          if (!previous || JSON.stringify(templateItems(previous)) !== JSON.stringify(items)) {
            const prior = existing?.payload as Template | undefined
            await repo.saveTemplate({ id: saved.id, name: saved.name, sport: saved.sport, minutes: saved.minutes,
              description: saved.description, note: '', archived: false, ...prior, items })
          }
        }
      }
      const newCompletion = saved.status === 'completed' && previous?.status !== 'completed'
      const newRecords = newCompletion ? records(saved, await repo.workouts({ status: 'completed', startsAt: { lt: new Date(saved.startsAt) } })) : []
      if (newCompletion)
        await this.context.publish(workoutCompleted, { id: saved.id, records: newRecords, notify: prefs.notices.record }, tx)
      return { workout: saved, records: newRecords }
    })
  }
  async series(input: z.infer<typeof planSeries>) {
    if (input.base.status !== 'planned' || input.base.revision !== 0) throw new BadRequestException('Серия должна начинаться с новой запланированной тренировки')
    const prefs = await this.preferences.get()
    const start = localDate(input.base.startsAt, prefs.timeZone, true)
    const startTime = Date.parse(input.base.startsAt)
    const duration = Date.parse(input.base.endsAt) - startTime
    const withinMinute = (startTime % minute + minute) % minute
    const copies = [input.base, ...input.ids.map((id, index) => {
      try {
        const nextMinute = fromLocal(addDays(start, (index + 1) * input.everyDays) + start.slice(10), prefs.timeZone)
        const nextStart = Date.parse(nextMinute) + withinMinute
        return { ...input.base, id, revision: 0, startsAt: new Date(nextStart).toISOString(), endsAt: new Date(nextStart + duration).toISOString() }
      } catch {
        throw new BadRequestException('В серии есть недопустимые дата или время. Проверьте интервал и часовой пояс.')
      }
    })]
    return { count: await this.context.transaction(tx => new Repository(tx).insertWorkouts(copies)) }
  }
  async weekly(input: z.infer<typeof weeklySeries>) {
    if (input.base.status !== 'planned' || input.base.revision !== 0 ||
      new Set(input.days).size !== input.days.length || input.days.some((day, index) => index > 0 && day <= input.days[index - 1]))
      throw new BadRequestException('Проверьте даты серии')
    const duration = input.base.minutes * minute
    let rows: Workout[]
    try {
      rows = input.days.map((day, index) => {
        const start = fromLocal(day + 'T' + input.time, input.timeZone)
        return { ...input.base, id: index ? crypto.randomUUID() : input.base.id, seriesId: input.seriesId,
          startsAt: start, endsAt: new Date(Date.parse(start) + duration).toISOString() }
      })
    } catch { throw new BadRequestException('В серии есть несуществующее местное время') }
    return this.context.transaction(async tx => {
      const repo = new Repository(tx)
      const existing = await tx.traningWorkout.findUnique({ where: { id: input.base.id } })
      if (existing) {
        const saved = await repo.getWorkout(input.base.id)
        if (saved.seriesId === input.seriesId) return { count: rows.length }
        throw new ConflictException('Идентификатор уже используется')
      }
      if (input.createTemplate) {
        const { id, name, sport, minutes, description, note, items } = input.base
        await repo.saveTemplate({ id, name, sport, minutes, description, note, items, archived: false })
      }
      return { count: await repo.insertWorkouts(rows) }
    })
  }
  async changeSeries(input: z.infer<typeof seriesChange>) {
    const prefs = await this.preferences.get()
    return this.context.transaction(async tx => {
      const repo = new Repository(tx)
      const anchor = await repo.getWorkout(input.anchor)
      if (!anchor.seriesId || anchor.status !== 'planned') throw new BadRequestException('Серия недоступна')
      if (input.action === 'move' && !input.date || input.action === 'edit' && !input.name)
        throw new BadRequestException('Укажите параметры изменения')
      const original = localDate(anchor.startsAt, prefs.timeZone)
      const delta = input.date ? Math.round((Date.parse(input.date) - Date.parse(original)) / 86400000) : 0
      const rows = (await repo.workouts({ status: 'planned' })).filter(row => row.seriesId === anchor.seriesId &&
        (input.scope === 'all' || Date.parse(row.startsAt) >= Math.max(Date.parse(anchor.startsAt), Date.now())))
      for (const row of rows) {
        let startsAt = row.startsAt
        let endsAt = row.endsAt
        if (input.action === 'move') {
          try {
            const local = localDate(row.startsAt, prefs.timeZone, true)
            startsAt = fromLocal(addDays(local, delta) + local.slice(10), prefs.timeZone)
            endsAt = new Date(Date.parse(startsAt) + Date.parse(row.endsAt) - Date.parse(row.startsAt)).toISOString()
          } catch { throw new BadRequestException('В серии есть несуществующее местное время') }
        }
        await repo.saveWorkout({ ...row, startsAt, endsAt, name: input.action === 'edit' ? input.name! : row.name,
          status: input.action === 'cancel' ? 'cancelled' : row.status })
      }
      return { count: rows.length }
    })
  }
  async importCatalog(dto: unknown, preview: boolean) {
    const imported = validate(z.strictObject({ version: z.literal(1), exercises: z.array(z.unknown()), updateExisting: z.boolean().optional() }), dto)
    const current = await this.catalog()
    const ids = new Map(current.map(value => [value.id, value]))
    const keys = new Map(current.map(value => [exerciseKey(value), value]))
    const accepted: Exercise[] = []
    const updates: Exercise[] = []
    const duplicates: string[] = []
    const errors: string[] = []
    const seen = new Set<string>()
    for (const [index, input] of imported.exercises.entries()) {
      const raw = input && typeof input === 'object' && !Array.isArray(input) ? input as Record<string, unknown> : undefined
      const normalized = raw ? { ...raw,
        ...Object.fromEntries(['video', 'image', 'imageSource'].filter(key => raw[key] === '').map(key => [key, undefined])),
        ...(raw.growth === 0 ? { growth: undefined } : {}),
        sport: ({ bodyweight: 'functional', stretching: 'mobility', balance: 'functional' } as Record<string, string>)[String(raw.sport)] ?? raw.sport,
        kind: ({ conditioning: 'endurance', mobility: 'stretch' } as Record<string, string>)[String(raw.kind)] ?? raw.kind,
        metrics: Array.isArray(raw.metrics) ? raw.metrics.map(value => value === 'durationSeconds' ? 'seconds' : value) : raw.metrics,
      } : input
      const parsed = exercise.safeParse(normalized)
      if (!parsed.success) { errors.push('Строка ' + (index + 1) + ' · ' + parsed.error.issues.map(issue => issue.path.join('.')).join(', ')); continue }
      const value = enrichExercise(parsed.data)
      const key = exerciseKey(value)
      if (seen.has(value.id) || seen.has(key)) { duplicates.push(value.name); continue }
      seen.add(value.id); seen.add(key)
      const byId = ids.get(value.id)
      const byKey = keys.get(key)
      if (byId && byKey && byId.id !== byKey.id) { errors.push(value.name + ' · идентификатор и название принадлежат разным упражнениям'); continue }
      const match = byId ?? byKey
      if (!match) { accepted.push(value); continue }
      const samePortableImage = match.image?.startsWith('/traning-media/') && value.image?.startsWith('data:image/') &&
        match.imageSource === value.imageSource && match.credit === value.credit
      const normalize = (record: Exercise) => JSON.stringify(exercise.parse({ ...record, id: match.id, createdAt: undefined,
        pinRank: undefined, image: samePortableImage ? match.image : record.image }))
      if (normalize(match) === normalize(value)) duplicates.push(value.name)
      else updates.push({ ...value, id: match.id, pinRank: match.pinRank })
    }
    if (preview) return { count: accepted.length, duplicates, updates: updates.map(value => value.name), errors }
    if (errors.length) throw new BadRequestException(errors)
    const count = await this.context.transaction(async tx => {
      const repo = new Repository(tx)
      const inserted = await repo.importExercises(accepted)
      if (imported.updateExisting) for (const value of updates) await repo.saveExercise(value)
      return inserted
    })
    return { count, duplicates, updates: imported.updateExisting ? updates.map(value => value.name) : [], errors }
  }
  async export(): Promise<Backup> {
    const [exercises, templates, workouts, measurements, preferences] = await Promise.all([
      this.catalog(), this.repo.templates(), this.repo.workouts(), this.repo.measurements(), this.preferences.get(),
    ])
    return { version: 1, exercises, templates, workouts, settings: preferences,
      measurements: measurements.map(({ calculated: _calculated, ...value }) => value) }
  }
  async restore(dto: unknown) {
    const value = validate(backup, dto)
    const restored = await this.context.transaction(tx => new Repository(tx).restore(value))
    await this.preferences.save(value.settings)
    return restored
  }
  async reminders() {
    const prefs = await this.preferences.get()
    const now = new Date()
    const today = localDate(now, prefs.timeZone)
    const db = this.context.db
    await db.traningUpload.deleteMany({ where: { createdAt: { lt: new Date(+now - 86_400_000) } } })
    const planned = await db.traningWorkout.findMany({ where: { status: 'planned', startsAt: { lte: new Date(+now + prefs.leadMinutes * minute) } } })
    for (const row of planned) {
      const name = (row.payload as { name: string }).name
      if (+row.endsAt + prefs.missedMinutes * minute <= +now) {
        await this.context.transaction(async tx => {
          const result = await tx.traningWorkout.updateMany({ where: { id: row.id, revision: row.revision, status: 'planned' },
            data: { status: 'missed', revision: { increment: 1 } } })
          if (result.count && prefs.notices.missed) await new Repository(tx).notice('missed:' + row.id, 'Пропущена тренировка · ' + name)
        })
      } else if (prefs.notices.upcoming && +row.startsAt >= +now) {
        await this.repo.notice('upcoming:' + row.id + ':' + row.startsAt.toISOString(), 'Скоро тренировка · ' + name)
      }
    }
    const latest = await db.traningMeasurement.findFirst({ orderBy: { day: 'desc' } })
    const first = await db.traningWorkout.findFirst({ orderBy: { startsAt: 'asc' } })
    const firstMeasurement = await db.traningMeasurement.findFirst({ orderBy: { day: 'asc' } })
    const baseline = [first ? localDate(first.startsAt, prefs.timeZone) : today, firstMeasurement?.day ?? today, today].sort()[0]
    const lastCheck = latest?.day ?? baseline
    const measurementCycle = interval(today, lastCheck, prefs.measurementDays)
    if (prefs.notices.measurement && measurementCycle > 0)
      await this.repo.notice('measurement:' + lastCheck + ':' + measurementCycle, 'Пора обновить физические параметры')
    const recent = await db.traningWorkout.findFirst({ where: { status: 'completed' }, orderBy: { startsAt: 'desc' } })
    const lastWorkout = recent ? localDate(recent.startsAt, prefs.timeZone) : baseline
    const inactivityCycle = interval(today, lastWorkout, prefs.inactivityDays)
    if (prefs.notices.inactivity && inactivityCycle > 0)
      await this.repo.notice('inactivity:' + lastWorkout + ':' + inactivityCycle, 'Давно не было завершённых тренировок')
    if (Number(localDate(now, prefs.timeZone, true).slice(11, 13)) < prefs.summaryHour) return
    const week = startWeek(today, prefs.monday)
    const month = today.slice(0, 7) + '-01'
    const previousMonth = addDays(month, -1).slice(0, 7) + '-01'
    for (const [type, start, end, label] of [
      ['weekly', addDays(week, -7), week, 'Прошлая неделя'], ['monthly', previousMonth, month, 'Прошлый месяц'],
    ] as const) {
      if (!prefs.notices[type] || baseline >= end) continue
      const matches = await this.repo.workouts({ status: 'completed', startsAt: {
        gte: new Date(fromLocal(start + 'T00:00', prefs.timeZone)), lt: new Date(fromLocal(end + 'T00:00', prefs.timeZone)),
      } })
      const minutes = Math.round(matches.reduce((total, row) => total + row.elapsed, 0) / 60)
      await this.repo.notice(type + ':' + start, label + ' · ' + matches.length + ' трен. · ' + minutes + ' мин')
    }
  }
}

@ApiTags('traning')
@ApiCookieAuth('session')
@Controller('modules/traning')
class TrainingController {
  constructor(private readonly service: Training) {}

  @Get('exercises') exercises() { return this.service.run(() => this.service.catalog()) }
  @Post('catalog-clear') clearCatalog() {
    return this.service.run(async () => {
      await this.service.catalog()
      return this.service.context.transaction(async tx => {
        const repo = new Repository(tx)
        const ids = (await repo.exercises()).map(value => value.id)
        await repo.deleteExercises(ids)
        return { count: ids.length }
      })
    })
  }
  @Put('exercises') saveExercise(@Body() body: unknown) {
    return this.service.body(body, input => this.service.repo.saveExercise(validate(exercise, input)))
  }
  @Put('exercise-batch') adjustExercises(@Body() body: unknown) {
    return this.service.body(body, input => {
      const operation = validate(exerciseBatch, input)
      return this.service.context.transaction(async tx => {
        const repo = new Repository(tx)
        if (operation.action === 'delete') await repo.deleteExercises(operation.ids)
        else await repo.updateExercises(operation.ids, operation.action === 'update' ? operation.changes : {}, operation.action === 'order')
        return { ids: operation.ids }
      })
    })
  }
  @Post('exercise-image') importExerciseImage(@Body() body: unknown) {
    return this.service.run(() => licensedImage(validate(z.strictObject({ url: z.url({ protocol: /^https$/ }) }), body).url))
  }
  @Post('catalog-preview') preview(@Body() body: unknown) { return this.service.body(body, input => this.service.importCatalog(input, true)) }
  @Post('catalog-import') importCatalog(@Body() body: unknown) { return this.service.body(body, input => this.service.importCatalog(input, false)) }
  @Get('templates') templates() { return this.service.run(() => this.service.repo.templates()) }
  @Put('templates') saveTemplate(@Body() body: unknown) {
    return this.service.body(body, input => this.service.repo.saveTemplate(validate(template, input)))
  }
  @Delete('templates/:key') deleteTemplate(@Param('key') key: string) {
    return this.service.run(() => this.service.repo.deleteTemplate(validate(identifier, key)))
  }
  @Put('templates/:key/preferences') updateTemplatePreferences(@Param('key') key: string, @Body() input: unknown) {
    return this.service.run(() => this.service.repo.updateTemplatePreferences(validate(identifier, key), validate(templatePreferences.partial(), input)))
  }
  @Put('template-pins') reorderPins(@Body() body: unknown) {
    const format = z.array(identifier).refine(ids => new Set(ids).size === ids.length)
    return this.service.body(body, input => this.service.context.transaction(tx => new Repository(tx).reorderPins(validate(format, input))))
  }
  @Get('workouts') workouts() { return this.service.run(() => this.service.repo.workouts()) }
  @Get('calendar') calendar(@Query('from') from: unknown, @Query('to') to: unknown, @Query('today') today: unknown, @Query('zone') zone: unknown) {
    const range = validate(calendarRange, { from, to })
    const date = validate(z.iso.date(), today)
    const timeZone = validate(settings.shape.timeZone, zone)
    const at = (day: string) => new Date(fromLocal(day + 'T00:00', timeZone))
    return this.service.run(() => this.service.repo.calendar(at(range.from), at(addDays(range.to, 1)), at(date), at(addDays(date, 1))))
  }
  @Get('workouts/:key') getWorkout(@Param('key') key: string) {
    return this.service.run(() => this.service.repo.getWorkout(validate(identifier, key)))
  }
  @Put('workouts') saveWorkout(@Body() body: unknown) {
    return this.service.body(body, input => this.service.saveWorkout(validate(workout, input)))
  }
  @Post('series') series(@Body() body: unknown) {
    return this.service.body(body, input => this.service.series(validate(planSeries, input)))
  }
  @Post('series/weekly') weekly(@Body() body: unknown) {
    return this.service.body(body, input => this.service.weekly(validate(weeklySeries, input)))
  }
  @Post('series/change') changeSeries(@Body() body: unknown) {
    return this.service.body(body, input => this.service.changeSeries(validate(seriesChange, input)))
  }
  @Get('measurements') measurements() { return this.service.run(() => this.service.repo.measurements()) }
  @Put('measurements') saveMeasurement(@Body() body: unknown) {
    return this.service.run(() => this.service.repo.saveMeasurement(validate(measurement, body)))
  }
  @Get('preferences') preferences() { return this.service.run(() => this.service.preferences.get()) }
  @Put('preferences') configure(@Body() body: unknown) {
    return this.service.body(body, input => this.service.preferences.save(input))
  }
  @Get('backup') export() { return this.service.run(() => this.service.export()) }
  @Post('restore') restore(@Body() body: unknown) { return this.service.body(body, input => this.service.restore(input)) }
  @Put('uploads/:key') upload(@Param('key') key: string, @Body() body: unknown) {
    return this.service.run(() => this.service.upload(validate(identifier, key), validate(chunk, body)))
  }
  @Get('notices') notices(@Query('all') all?: string) {
    return this.service.run(() => this.service.context.db.traningNotice.findMany({
      where: all === 'true' ? undefined : { read: false }, orderBy: { createdAt: 'desc' },
    }))
  }
  @Put('notices') markRead() {
    return this.service.run(() => this.service.context.db.traningNotice.updateMany({ where: { read: false }, data: { read: true } }))
  }
}
export const backend: ModuleBackend = { controllers: [TrainingController], providers: [Training] }
