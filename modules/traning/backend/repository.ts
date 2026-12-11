import { ConflictException, NotFoundException } from '@nestjs/common'
import { Prisma } from '../../../database/generated/client'
import type { Backup, Exercise, Measurement, Result, Template, Workout, WorkoutCalendarRow } from '../contracts'
import { calculate } from '../calculations'
import type { Measured } from '../calculations'
import { enrichExercise, isBuiltinExercise } from './catalog-data'

export const models = ['traningExercise', 'traningTemplate', 'traningWorkout', 'traningResult', 'traningSet',
  'traningMeasurement', 'traningNotice', 'traningUpload'] as const
const include = { results: { include: { sets: { orderBy: { position: 'asc' as const } } } } }
type WorkoutRow = Prisma.TraningWorkoutGetPayload<{ include: typeof include }>
type SetDetails = Omit<Result['sets'][number], 'weight' | 'reps'>
type ResultPayload = Omit<Result, 'itemId' | 'sets'> & { setDetails?: SetDetails[] }
const json = (value: object) => JSON.parse(JSON.stringify(value)) as Prisma.InputJsonObject
const read = <T>(value: Prisma.JsonValue): T => value as T
export const exerciseKey = (value: Exercise) => value.sport + ':' + value.name.normalize('NFKC').toLowerCase().replace(/ё/g, 'е').replace(/\s+/g, ' ')

function toWorkout(row: WorkoutRow): Workout {
  return {
    ...read<Omit<Workout, 'results'>>(row.payload), id: row.id, startsAt: row.startsAt.toISOString(),
    endsAt: row.endsAt.toISOString(), status: row.status as Workout['status'], revision: row.revision,
    results: row.results.map(({ itemId, payload, sets }) => {
      const { setDetails, ...result } = read<ResultPayload>(payload)
      return { ...result, itemId,
        sets: sets.map(({ reps, weight, position }) => ({ ...setDetails?.[position], reps, weight: weight ?? undefined })),
      }
    }),
  }
}
function workoutData(value: Workout) {
  const { id, startsAt, endsAt, status, revision: _revision, results: _results, ...snapshot } = value
  return { id, startsAt: new Date(startsAt), endsAt: new Date(endsAt), status, payload: json(snapshot) }
}
export class Repository {
  constructor(readonly db: Pick<Prisma.TransactionClient, typeof models[number]>) {}

  async exercises() {
    return (await this.db.traningExercise.findMany()).filter(row => !row.key.startsWith('deleted:'))
      .map(row => enrichExercise(read<Exercise>(row.payload)))
  }
  async importExercises(exercises: Exercise[]) {
    return (await this.db.traningExercise.createMany({
      data: exercises.map(value => ({ id: value.id, key: exerciseKey(value), payload: json(value) })), skipDuplicates: true,
    })).count
  }
  async saveExercise(value: Exercise) {
    const previous = await this.db.traningExercise.findUnique({ where: { id: value.id } })
    if (previous?.key.startsWith('deleted:')) throw new ConflictException('Упражнение удалено. Сохраните его как копию.')
    const stored = previous && read<Exercise>(previous.payload)
    const primaryChanged = stored && isBuiltinExercise(value.id) &&
      JSON.stringify(enrichExercise(stored).primary) !== JSON.stringify(value.primary)
    const saved = { ...value, primaryCustomized: stored?.primaryCustomized || value.primaryCustomized || primaryChanged || undefined,
      createdAt: stored ? stored.createdAt : value.createdAt ?? new Date().toISOString() }
    await this.db.traningExercise.upsert({
      where: { id: value.id }, create: { id: value.id, key: exerciseKey(saved), payload: json(saved) },
      update: { key: exerciseKey(saved), payload: json(saved) },
    })
    return enrichExercise(saved)
  }
  async updateExercises(ids: string[], changes: Partial<Pick<Exercise, 'favorite' | 'archived' | 'pinRank' | 'primary' | 'category'>>, order = false) {
    const ranks = new Map(ids.map((id, index) => [id, index]))
    const rows = await this.db.traningExercise.findMany({ where: { id: { in: ids } }, orderBy: { id: 'asc' } })
    for (const row of rows) {
      if (row.key.startsWith('deleted:')) continue
      const value = read<Exercise>(row.payload)
      if (order && (value.pinRank == null || value.archived)) continue
      await this.db.traningExercise.update({ where: { id: row.id }, data: {
        payload: json({ ...value, ...changes, ...(changes.primary && isBuiltinExercise(row.id) ? { primaryCustomized: true } : {}),
          ...(order ? { pinRank: ranks.get(row.id) } : {}) }),
      } })
    }
  }
  async deleteExercises(ids: string[]) {
    await this.db.traningExercise.deleteMany({ where: { id: { in: ids.filter(id => !isBuiltinExercise(id)) } } })
    for (const id of ids.filter(isBuiltinExercise).sort())
      await this.db.traningExercise.updateMany({ where: { id }, data: { key: 'deleted:' + id, payload: {} } })
  }
  async templates() {
    return (await this.db.traningTemplate.findMany()).map(row => read<Template>(row.payload))
  }
  async saveTemplate(value: Template) {
    const existing = await this.db.traningTemplate.findUnique({ where: { id: value.id } })
    const previous = existing ? read<Template>(existing.payload) : undefined
    const saved = { ...previous, ...value, createdAt: previous ? previous.createdAt : new Date().toISOString() }
    await this.db.traningTemplate.upsert({
      where: { id: value.id }, create: { id: value.id, payload: json(saved) }, update: { payload: json(saved) },
    })
    return saved
  }
  async deleteTemplate(id: string) {
    await this.db.traningTemplate.deleteMany({ where: { id } })
    return { id }
  }
  async updateTemplatePreferences(id: string, changes: Partial<Pick<Template, 'favorite' | 'pinRank' | 'archived'>>) {
    const row = await this.db.traningTemplate.findUnique({ where: { id } })
    if (!row) throw new NotFoundException('Шаблон не найден')
    const value = { ...read<Template>(row.payload), ...changes }
    await this.db.traningTemplate.update({ where: { id }, data: { payload: json(value) } })
    return value
  }
  async reorderPins(ids: string[]) {
    const rows = await this.db.traningTemplate.findMany({ where: { id: { in: ids } } })
    const ranks = new Map(ids.map((id, index) => [id, index]))
    for (const row of rows) {
      const value = read<Template>(row.payload)
      if (value.archived || value.pinRank == null) continue
      await this.db.traningTemplate.update({ where: { id: row.id }, data: { payload: json({ ...value, pinRank: ranks.get(row.id) }) } })
    }
    return { ids }
  }
  async workouts(where?: Prisma.TraningWorkoutWhereInput) {
    return (await this.db.traningWorkout.findMany({ where, include, orderBy: [{ startsAt: 'desc' }, { id: 'asc' }] })).map(toWorkout)
  }
  async calendar(from: Date, to: Date, startToday: Date, endToday: Date): Promise<WorkoutCalendarRow[]> {
    const rows = await this.db.traningWorkout.findMany({
      where: { status: { not: 'cancelled' }, OR: [
        { startsAt: { gte: from, lt: to } }, { startsAt: { gte: startToday, lt: endToday } },
        { status: { in: ['planned', 'missed', 'active'] }, startsAt: { lt: startToday } },
        { status: 'completed', endsAt: { gte: startToday } },
        { status: 'completed', payload: { path: ['finishedAt'], gte: startToday.toISOString(), lt: endToday.toISOString() } },
      ] },
      select: { id: true, status: true, startsAt: true, endsAt: true, payload: true },
    })
    return rows.map(({ id, startsAt, endsAt, status, payload }) => {
      const { name, sport, minutes, scheduled, finishedAt, seriesId } = read<WorkoutCalendarRow>(payload)
      return { id, name, sport, minutes, scheduled, finishedAt, seriesId, startsAt: startsAt.toISOString(),
        endsAt: endsAt.toISOString(), status: status as Workout['status'] }
    })
  }
  async getWorkout(id: string) {
    const row = await this.db.traningWorkout.findUnique({ where: { id }, include })
    if (!row) throw new NotFoundException('Тренировка не найдена')
    return toWorkout(row)
  }
  async saveWorkout(value: Workout) {
    const { id, revision } = value
    const data = workoutData(value)
    if (revision === 0) {
      await this.db.traningWorkout.create({ data })
    } else {
      const updated = await this.db.traningWorkout.updateMany({
        where: { id, revision }, data: { ...data, revision: { increment: 1 } },
      })
      if (!updated.count) throw new ConflictException('Тренировка изменилась в другой вкладке')
      await this.db.traningResult.deleteMany({ where: { workoutId: id } })
    }
    await this.writeResults([value])
    return toWorkout(await this.db.traningWorkout.findUniqueOrThrow({ where: { id }, include }))
  }
  private async writeResults(values: Workout[]) {
    const results = values.flatMap(({ id, results }) => results.map(({ itemId, sets, ...payload }) => {
      const setDetails = sets.map(({ reps: _reps, weight: _weight, ...detail }) => detail)
      return { workoutId: id, itemId, payload: json({
        ...payload, setDetails: setDetails.some(detail => Object.keys(detail).length) ? setDetails : undefined,
      }) }
    }))
    if (!results.length) return
    await this.db.traningResult.createMany({ data: results })
    const sets = values.flatMap(({ id, results }) => results.flatMap(result => result.sets.map(({ reps, weight }, position) => ({
      workoutId: id, itemId: result.itemId, position, reps, weight,
    }))))
    if (sets.length) await this.db.traningSet.createMany({ data: sets })
  }
  async insertWorkouts(values: Workout[], skipDuplicates = false) {
    const unique = new Map<string, Workout>()
    for (const value of values) {
      if (unique.has(value.id) && !skipDuplicates) throw new ConflictException('Повторяется идентификатор тренировки')
      if (!unique.has(value.id)) unique.set(value.id, value)
    }
    const inserted = await this.db.traningWorkout.createManyAndReturn({
      data: [...unique.values()].map(workoutData), select: { id: true }, skipDuplicates,
    })
    await this.writeResults(inserted.map(row => unique.get(row.id)!))
    return inserted.length
  }
  async measurements(): Promise<Measured[]> {
    return (await this.db.traningMeasurement.findMany({ orderBy: { day: 'desc' } })).map(row => ({
      ...read<Measurement>(row.payload), calculated: read<Measured['calculated']>(row.calculated),
    }))
  }
  async saveMeasurement(value: Measurement) {
    const calculated = calculate(value)
    const data = { day: value.day, payload: json(value), calculated }
    await this.db.traningMeasurement.upsert({
      where: { id: value.id }, create: { id: value.id, ...data }, update: data,
    })
    return { ...value, calculated }
  }
  async restore(value: Backup) {
    const exercises = await this.importExercises(value.exercises)
    const templates = (await this.db.traningTemplate.createMany({
      data: value.templates.map(value => ({ id: value.id, payload: json(value) })), skipDuplicates: true,
    })).count
    const measurements = (await this.db.traningMeasurement.createMany({
      data: value.measurements.map(value => ({ id: value.id, day: value.day, payload: json(value), calculated: calculate(value) })),
      skipDuplicates: true,
    })).count
    const workouts = await this.insertWorkouts(value.workouts, true)
    return { exercises, templates, measurements, workouts }
  }
  notice(id: string, label: string) {
    return this.db.traningNotice.upsert({ where: { id }, create: { id, label }, update: {} })
  }
}
export function translate(error: unknown): never {
  if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002')
    throw new ConflictException('Запись с таким идентификатором, названием или датой уже существует')
  throw error
}
