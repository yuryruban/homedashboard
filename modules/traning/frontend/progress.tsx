import { TrainingFilters, TrainingHistory, TrainingLayout } from './layout'
import { useState } from 'react'
import { useSearchParams } from 'react-router-dom'
import { Button, Card, Flex, Input, Progress, Segmented, Select, Statistic, Typography, theme } from 'antd'
import { addDays, history, localDate, records, startWeek, weightProgress } from '../calculations'
import type { Measured } from '../calculations'
import type { Exercise, Settings, Workout } from '../contracts'
import { matchesMuscle, muscleGroup } from '../classification'
import { calculationLabels, measureLabels } from './parameters'
import { DataState, Empty, factor, options, sportNames, unit, useData, usePrefs } from './shared'

const periods = { week: 'Неделя', month: 'Месяц', quarter: '3 месяца', half: '6 месяцев', year: 'Год', all: 'Всё время', custom: 'Свой период' }
const buckets = { day: 'По дням', week: 'По неделям', month: 'По месяцам' }
const sum = <T,>(items: T[], get: (value: T) => number) => items.reduce((total, item) => total + get(item), 0)
const max = <T,>(items: T[], get: (value: T) => number) => items.reduce((best, item) => Math.max(best, get(item)), 0)
const nice = (value: number) => Number(value.toFixed(1))
const avg = (values: number[]) => values.length ? nice(sum(values, value => value) / values.length) : null
const met: Partial<Record<Exercise['sport'], number>> = { strength: 3.5, functional: 5 }
const asOptions = (values: string[]) => [...new Set(values)].sort((a, b) => a.localeCompare(b, 'ru')).map(value => ({ label: value, value }))
type MetricProps = { label: string; value: string | number | null; unit?: string }
function Metrics({ values }: { values: MetricProps[] }) {
  return <div className="training-metrics">{values.map(value => <Statistic key={value.label} title={value.label} value={value.value ?? '—'} suffix={value.value === null ? undefined : value.unit} />)}</div>
}
function Chart({ values, title, suffix }: { values: { label: string; value: number }[]; title: string; suffix: string }) {
  const { token } = theme.useToken()
  const [selected, setSelected] = useState<string>()
  const scale = max(values, value => Math.abs(value.value)) || 1
  return <Card size="small" title={title}>
    {values.length ? <div className="traning-chart" role="group" aria-label={title}>
      {values.map(value => <button key={value.label} type="button" onClick={() => setSelected(value.label)} aria-pressed={selected === value.label}
        aria-label={value.label + ', ' + nice(value.value) + ' ' + suffix}>
        <span>{value.label}{selected === value.label ? ' · ' + nice(value.value) + ' ' + suffix : ''}</span>
        <span className="bar" style={{ backgroundColor: token.colorPrimary, width: Math.max(1, Math.abs(value.value) / scale * 100) + '%' }} />
      </button>)}
    </div> : <Typography.Text type="secondary">Нет данных за период</Typography.Text>}
  </Card>
}
function beginning(period: keyof typeof periods, today: string, custom: string) {
  if (period === 'all' || period === 'custom') return period === 'all' ? '' : custom
  if (period === 'week') return addDays(today, -6)
  const count = { month: 1, quarter: 3, half: 6, year: 12 }[period]
  const date = new Date(today.slice(0, 7) + '-01T00:00:00Z')
  date.setUTCMonth(date.getUTCMonth() - count)
  const lastDate = new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth() + 1, 0)).getUTCDate()
  date.setUTCDate(Math.min(Number(today.slice(-2)), lastDate))
  return date.toISOString().slice(0, 10)
}

export function ProgressPage() {
  const { prefs } = usePrefs()
  const workouts = useData<Workout[]>('workouts')
  const measurements = useData<Measured[]>('measurements')
  const [period, setPeriod] = useState<keyof typeof periods>('month')
  const [grouping, setGrouping] = useState<keyof typeof buckets>('day')
  const today = localDate(new Date(), prefs.timeZone)
  const [customStart, setStart] = useState(addDays(today, -30))
  const [customEnd, setEnd] = useState(today)
  const [sport, setSport] = useState<Exercise['sport']>()
  const [params] = useSearchParams()
  const [exercise, setExercise] = useState<string | undefined>(() => params.get('exercise') ?? undefined)
  const [training, setTraining] = useState<string>()
  const [muscle, setMuscle] = useState<string>()
  const [physical, setPhysical] = useState('weight')
  const start = beginning(period, today, customStart)
  const end = period === 'custom' ? customEnd : today
  const dayOf = (row: Workout) => localDate(row.startsAt, prefs.timeZone)
  const workoutMatches = (value: Workout) => (!sport || value.sport === sport) && (!training || value.name === training)
    && (!exercise && !muscle || value.items.some(item => (!exercise || item.exercise.id === exercise) &&
      (!muscle || matchesMuscle(muscle, [...item.exercise.primary, ...item.exercise.secondary], item.exercise))))
  const all = workouts.data ?? []
  const filtered = all.filter(workoutMatches)
  const current = filtered.filter(value => (!start || dayOf(value) >= start) && (!end || dayOf(value) <= end))
  const length = start && end && start <= end ? Math.round((Date.parse(end) - Date.parse(start)) / 86_400_000) + 1 : 0
  const before = length ? filtered.filter(value => dayOf(value) >= addDays(start, -length) && dayOf(value) < start && value.status === 'completed') : []
  const completed = current.filter(value => value.status === 'completed')
  const weights = measurements.data ?? []
  const rows = history(current).filter(({ item }) => (!exercise || item.exercise.id === exercise) &&
    (!muscle || matchesMuscle(muscle, [...item.exercise.primary, ...item.exercise.secondary], item.exercise)))
  const strength = rows.filter(row => row.item.exercise.sport === 'strength')
  const running = rows.filter(row => row.item.exercise.sport === 'run')
  const boxing = rows.filter(row => row.item.exercise.sport === 'boxing')
  const scheduled = current.filter(row => row.scheduled && (row.status === 'completed' || Date.parse(row.endsAt) <= Date.now()))
  const completedSchedule = scheduled.filter(row => row.status === 'completed').length
  const runDistance = sum(running, row => row.values.distance)
  const runTime = sum(running, row => row.values.seconds)
  const pairedRuns = running.filter(row => row.values.seconds && row.values.distance)
  const pairedDistance = sum(pairedRuns, row => row.values.distance)
  const pairedTime = sum(pairedRuns, row => row.values.seconds)
  const averagePace = pairedDistance ? pairedTime / pairedDistance : avg(running.map(row => row.values.pace).filter(Boolean))
  const topPace = running.map(row => row.values.pace).filter(Boolean).sort((a, b) => a - b)[0]
  const averageSpeed = pairedTime ? pairedDistance * 3600 / pairedTime : avg(running.map(row => row.values.speed).filter(Boolean))
  const K = (value: number, metric: 'weight' | 'distance' | 'pace' | 'speed') => nice(value * factor(metric, prefs))
  const U = (metric: 'weight' | 'distance' | 'pace' | 'speed') => unit(metric, prefs)
  const minutes = sum(completed, value => value.elapsed) / 60
  const calories = completed.flatMap(value => {
    const weight = weights.find(row => row.day <= dayOf(value) && row.weight !== undefined)?.weight
    const valueMet = met[value.sport]
    return valueMet && weight && value.elapsed ? [valueMet * 3.5 * weight * (value.elapsed / 60) / 200] : []
  })
  const exerciseOptions = Array.from(new Map(all.flatMap(row => row.items.map(({ exercise }) => [exercise.id, { label: exercise.name, value: exercise.id }]))).values())
  const recent = completed.flatMap(workout => records(workout, all))
  const currentPhysical = weights.filter(row => (!start || row.day >= start) && (!end || row.day <= end))
  const weightTarget = weights[0]?.target ?? prefs.weightGoal
  const goal = weightProgress(weights.filter(row => row.weight !== undefined).at(-1)?.weight, weights.find(row => row.weight !== undefined)?.weight, weightTarget)
  const physicalLabels = { ...measureLabels, ...calculationLabels }
  const groups = new Map<string, number>()
  for (const row of completed) {
    const day = dayOf(row)
    const bucket = grouping === 'week' ? startWeek(day, prefs.monday) : grouping === 'month' ? day.slice(0, 7) : day
    groups.set(bucket, (groups.get(bucket) ?? 0) + row.elapsed / 60)
  }
  const muscleVolume = new Map<string, number>()
  for (const row of strength) {
    const primary = [...new Set(row.item.exercise.primary.map(muscleGroup))]
    for (const muscle of primary) muscleVolume.set(muscle, (muscleVolume.get(muscle) ?? 0) + row.values.volume / primary.length)
  }
  function resultLabel({ weight, reps, distance, rounds, seconds }: (typeof rows)[number]['values']) {
    return [weight && K(weight, 'weight') + ' ' + U('weight'), reps && reps + ' повт.', distance && K(distance, 'distance') + ' ' + U('distance'),
      rounds && rounds + ' раунд.', seconds && seconds + ' с'].filter(Boolean).join(' · ') || 'Отмечено выполненным'
  }
  return <TrainingLayout route="progress">
    <DataState query={workouts} /><DataState query={measurements} />
    <TrainingFilters active={[sport, exercise, muscle, training].filter(Boolean).length} filters={<>
      <Select allowClear aria-label="Вид спорта" placeholder="Вид спорта" value={sport} onChange={setSport} options={options(sportNames)} />
      <Select allowClear showSearch optionFilterProp="label" aria-label="Упражнение" placeholder="Упражнение" value={exercise} onChange={setExercise}
        style={{ width: 190 }} options={exerciseOptions} />
      <Select allowClear showSearch optionFilterProp="label" aria-label="Группа мышц" placeholder="Группа мышц" value={muscle} onChange={setMuscle}
        style={{ width: 160 }} options={asOptions(all.flatMap(row => row.items.flatMap(({ exercise }) => [...exercise.primary, ...exercise.secondary].map(muscleGroup))))} />
      <Select allowClear showSearch optionFilterProp="label" aria-label="Тренировка" placeholder="Тренировка" value={training} onChange={setTraining}
        style={{ width: 190 }} options={asOptions(all.map(row => row.name))} />
      <Button onClick={() => { setSport(undefined); setExercise(undefined); setMuscle(undefined); setTraining(undefined) }}>Сбросить фильтры</Button>
    </>}>
      <Select aria-label="Период" value={period} onChange={setPeriod} options={options(periods)} />
      {period === 'custom' && <>
        <Input aria-label="Начало периода" type="date" value={customStart} onChange={event => setStart(event.target.value)} style={{ width: 145 }} />
        <Input aria-label="Конец периода" type="date" value={customEnd} onChange={event => setEnd(event.target.value)} style={{ width: 145 }} />
      </>}
    </TrainingFilters>
    {workouts.data && !current.length && <Empty text="За этот период тренировок нет" />}
    <Card size="small" title="Общая статистика">
      <Metrics values={[
        { label: 'Завершено', value: completed.length }, { label: 'Общее время', value: nice(minutes), unit: 'мин' },
        { label: 'Дней с тренировками', value: new Set(completed.map(dayOf)).size }, { label: 'Упражнений выполнено', value: rows.length },
        { label: 'Выполнение плана', value: scheduled.length ? Math.round(100 * completedSchedule / scheduled.length) : null, unit: '%' },
        { label: 'Тренировок в неделю', value: length ? nice(completed.length * 7 / length) : null },
        { label: 'Расход для подходящих занятий, ориентир', value: calories.length ? Math.round(sum(calories, value => value)) : null, unit: 'ккал' },
      ]} />
      {!!length && <Typography.Paragraph>Предыдущий период ({length} дн.) · {before.length} трен. · {nice(sum(before, row => row.elapsed) / 60)} мин</Typography.Paragraph>}
      {!!calories.length && <Typography.Paragraph type="secondary">
        MET × 3,5 × вес (кг) × минуты / 200. Учтено {calories.length} силовых или функциональных занятий с данными.
      </Typography.Paragraph>}
      <Segmented aria-label="Группировка нагрузки" value={grouping} onChange={value => setGrouping(value as keyof typeof buckets)}
        options={Object.entries(buckets).map(([value, label]) => ({ value, label }))} />
    </Card>
    <div className="traning-grid">
      <Chart title="Время тренировок" values={[...groups].sort(([a], [b]) => a.localeCompare(b)).map(([label, value]) => ({ label, value }))} suffix="мин" />
      <Chart title="Тренировки по видам спорта" values={options(sportNames).flatMap(({ value, label }) => {
        const count = completed.filter(row => row.sport === value).length
        return count ? [{ label, value: count }] : []
      })} suffix="трен." />
    </div>
    {!!strength.length && <>
      <Card size="small" title="Силовые тренировки"><Metrics values={[
        { label: 'Подходы', value: sum(strength, row => row.values.sets) }, { label: 'Повторения', value: sum(strength, row => row.values.reps) },
        { label: 'Объём (вес × повторы)', value: K(sum(strength, row => row.values.volume), 'weight'), unit: U('weight') },
        { label: 'Максимальный вес', value: K(max(strength, row => row.values.weight), 'weight'), unit: U('weight') },
        { label: 'Средний рабочий вес', value: K(avg(strength.map(row => row.values.weight).filter(Boolean)) ?? 0, 'weight'), unit: U('weight') },
        { label: 'Оценка 1RM по Эпли (1–10 повт.)', value: K(max(strength, row => row.values.oneRm), 'weight'), unit: U('weight') },
      ]} /></Card>
      <div className="traning-grid">
        <Chart title="Объём по основным мышцам" values={[...muscleVolume].map(([label, value]) => ({ label, value: K(value, 'weight') }))} suffix={U('weight') ?? ''} />
        <Chart title="Рабочий вес" values={strength.slice().reverse().map(({ item, workout, values }) => ({
          label: dayOf(workout) + ' · ' + item.exercise.name + ' · ' + workout.id.slice(0, 4) + '/' + item.id.slice(0, 4), value: K(values.weight, 'weight'),
        }))} suffix={U('weight') ?? ''} />
      </div>
    </>}
    {!!running.length && <>
      <Card size="small" title="Бег"><Metrics values={[
        { label: 'Дистанция', value: K(runDistance, 'distance'), unit: U('distance') },
        { label: 'Продолжительность', value: nice(runTime / 60), unit: 'мин' },
        { label: 'Средний темп', value: averagePace ? K(averagePace, 'pace') : null, unit: U('pace') },
        { label: 'Лучший темп', value: topPace ? K(topPace, 'pace') : null, unit: U('pace') },
        { label: 'Средняя скорость', value: averageSpeed ? K(averageSpeed, 'speed') : null, unit: U('speed') },
        { label: 'Максимальная скорость', value: K(max(running, row => row.values.speed), 'speed'), unit: U('speed') },
      ]} /></Card>
      <div className="traning-grid">{(['distance', 'pace'] as const).map(metric => <Chart key={metric} title={metric === 'distance' ? 'Дистанция' : 'Темп'}
        values={running.slice().reverse().filter(row => row.values[metric] > 0).map(row => ({
          label: dayOf(row.workout) + ' · ' + row.item.exercise.name + ' · ' + row.item.id.slice(0, 5), value: K(row.values[metric], metric),
        }))} suffix={U(metric) ?? ''} />)}</div>
    </>}
    {!!boxing.length && <>
      <Card size="small" title="Бокс"><Metrics values={[
        { label: 'Тренировки', value: new Set(boxing.map(row => row.workout.id)).size },
        { label: 'Раунды', value: sum(boxing, row => row.values.rounds) },
        { label: 'Время занятий', value: nice(sum(completed.filter(row => row.sport === 'boxing'), row => row.elapsed) / 60), unit: 'мин' },
        { label: 'Активная работа', value: nice(sum(boxing, row => row.values.active) / 60), unit: 'мин' },
        { label: 'Средняя интенсивность', value: avg(boxing.map(row => row.values.intensity).filter(Boolean)) },
      ]} /></Card>
      <div className="traning-grid">{(['active', 'intensity'] as const).map(metric => <Chart key={metric}
        title={metric === 'active' ? 'Активная работа по раундам' : 'Интенсивность бокса'}
        values={boxing.slice().reverse().filter(row => row.values[metric] > 0).map(row => ({
          label: dayOf(row.workout) + ' · ' + row.item.exercise.name + ' · ' + row.item.id.slice(0, 5),
          value: metric === 'active' ? row.values.active / 60 : row.values.intensity,
        }))} suffix={metric === 'active' ? 'мин' : '/ 10'} />)}</div>
    </>}
    {!!recent.length && <Card size="small" title="Персональные рекорды"><Typography.Text>{recent.join(' · ')}</Typography.Text></Card>}
    {!!rows.length && <TrainingHistory rows={rows} rowKey={row => row.workout.id + row.item.id} tableWidth={690} label="История результатов"
      mobileCard={row => <Flex vertical gap={4}>
        <Typography.Text strong>{row.item.exercise.name}</Typography.Text>
        <Typography.Text>{resultLabel(row.values)}</Typography.Text>
        <Typography.Text type="secondary">{dayOf(row.workout)} · {row.workout.name}</Typography.Text>
      </Flex>}
      columns={[
        { title: 'Дата', render: (_, row) => dayOf(row.workout) },
        { title: 'Тренировка', render: (_, row) => row.workout.name }, { title: 'Упражнение', render: (_, row) => row.item.exercise.name },
        { title: 'Результат', render: (_, row) => resultLabel(row.values) },
      ]} />}
    <Card size="small" title="Физические параметры">
      <Select aria-label="Физический параметр" value={physical} options={options(physicalLabels)} onChange={setPhysical} style={{ minWidth: 220 }} />
      {goal !== null && <Flex vertical><Typography.Text>Прогресс к целевому весу</Typography.Text><Progress percent={goal} /></Flex>}
    </Card>
    <Chart title={physicalLabels[physical as keyof typeof physicalLabels]} values={currentPhysical.slice().reverse().flatMap(row => {
      const value = row[physical as keyof Measured] ?? row.calculated[physical as keyof Measured['calculated']]
      return typeof value === 'number' ? [{ label: row.day, value }] : []
    })} suffix="" />
  </TrainingLayout>
}
