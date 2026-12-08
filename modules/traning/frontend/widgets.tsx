import { List, Progress, Statistic, Typography } from 'antd'
import { Link } from 'react-router-dom'
import { addDays, localDate, records, startWeek, weightProgress } from '../calculations'
import type { Measured } from '../calculations'
import type { Workout } from '../contracts'
import { DataState, factor, root, unit, useData, usePrefs } from './shared'

const noData = <Typography.Text type="secondary">Пока нет данных</Typography.Text>
function WorkoutWidget({ type }: { type: 'today' | 'next' | 'active' | 'week' | 'records' }) {
  const query = useData<Workout[]>('workouts')
  const prefsQuery = usePrefs()
  const { prefs } = prefsQuery
  if (!query.data) return <DataState query={query} />
  if (!prefsQuery.data) return <DataState query={prefsQuery} />
  const all = query.data
  const date = localDate(new Date(), prefs.timeZone)
  const week = startWeek(date, prefs.monday)
  if (type === 'week') {
    const completed = all.filter(row => {
      const day = localDate(row.startsAt, prefs.timeZone)
      return row.status === 'completed' && day >= week && day < addDays(week, 7)
    })
    return <><Statistic title="Завершено" value={completed.length} suffix={prefs.weeklyGoal ? '/ ' + prefs.weeklyGoal : undefined} />
      <Typography.Text type="secondary">{Math.round(completed.reduce((sum, row) => sum + row.elapsed, 0) / 60)} мин</Typography.Text></>
  }
  if (type === 'records') {
    const notices = all.filter(row => row.status === 'completed').flatMap(row => records(row, all)).slice(0, 4)
    return notices.length ? <List size="small" dataSource={notices} renderItem={value => <List.Item>{value}</List.Item>} /> : noData
  }
  const visible = type === 'active' ? all.filter(row => row.status === 'active') : type === 'today'
    ? all.filter(row => localDate(row.startsAt, prefs.timeZone) === date).reverse()
    : all.filter(row => row.status === 'planned' && Date.parse(row.startsAt) > Date.now()).slice(-1)
  return visible.length ? <List size="small" dataSource={visible.slice(0, 5)} renderItem={row => <List.Item>
    <Link to={'/' + root + 'calendar?workout=' + row.id}>{row.name}</Link>
    <Typography.Text type="secondary">{localDate(row.startsAt, prefs.timeZone, true).replace('T', ' ')}</Typography.Text>
  </List.Item>} /> : noData
}
export const Active = () => <WorkoutWidget type="active" />
export const Next = () => <WorkoutWidget type="next" />
export const Today = () => <WorkoutWidget type="today" />
export const Week = () => <WorkoutWidget type="week" />
export const Records = () => <WorkoutWidget type="records" />

function BodyWidget({ type }: { type: 'weight' | 'nutrition' | 'goals' }) {
  const query = useData<Measured[]>('measurements')
  const workouts = useData<Workout[]>('workouts')
  const { prefs } = usePrefs()
  if (!query.data) return <DataState query={query} />
  const latest = query.data[0]
  const weights = query.data.filter(row => typeof row.weight === 'number')
  const [current, previous] = weights
  const kg = factor('weight', prefs)
  if (type === 'weight') return current?.weight === undefined ? noData : <Statistic title="Последнее измерение"
    value={Number((current.weight * kg).toFixed(1))} suffix={unit('weight', prefs)}
    prefix={previous?.weight === undefined ? undefined : <Typography.Text type="secondary" style={{ fontSize: 14 }}>
      Δ {Number(((current.weight - previous.weight) * kg).toFixed(1))}
    </Typography.Text>} />
  if (type === 'nutrition') return !latest?.calculated.calories ? noData : <>
    <Statistic title="Суточная цель, ориентир" value={latest.calculated.calories} suffix="ккал" />
    <Typography.Text>Б {latest.calculated.protein} · Ж {latest.calculated.lipids} · У {latest.calculated.carbs} г</Typography.Text>
  </>
  const now = localDate(new Date(), prefs.timeZone)
  const start = startWeek(now, prefs.monday)
  const weekly = workouts.data?.filter(row => {
    const day = localDate(row.startsAt, prefs.timeZone)
    return row.status === 'completed' && day >= start && day < addDays(start, 7)
  }).length ?? 0
  const progress = weightProgress(weights.at(-1)?.weight, current?.weight, latest?.target ?? prefs.weightGoal)
  return <>
    {!!prefs.weeklyGoal && <><Typography.Text>Тренировки недели · {weekly}/{prefs.weeklyGoal}</Typography.Text>
      <Progress percent={Math.min(100, Math.round(100 * weekly / prefs.weeklyGoal))} /></>}
    {progress !== null && <><Typography.Text>Целевой вес</Typography.Text><Progress percent={progress} /></>}
    {!prefs.weeklyGoal && progress === null && noData}
  </>
}
export const Weight = () => <BodyWidget type="weight" />
export const Nutrition = () => <BodyWidget type="nutrition" />
export const Goals = () => <BodyWidget type="goals" />
