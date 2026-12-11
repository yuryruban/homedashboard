import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { App, Button, InputNumber, Tag } from 'antd'
import { EmptyState, Failure, Loading } from '../../../packages/ui'
import { useRuntime } from '../../../packages/ui/runtime'
import type { Runtime } from '../../../packages/ui/runtime'
import { defaults, metrics } from '../contracts'
import type { Exercise, Metric, Plan, Settings, Workout } from '../contracts'
import { root } from './layout'

export { root }
export const key = ['module', 'traning']
export const sportNames = { strength: 'Силовая', run: 'Бег', boxing: 'Бокс', functional: 'Функциональная',
  cardio: 'Кардио', warmup: 'Разминка', mobility: 'Мобильность и растяжка', other: 'Другое' }
const sportColors = { strength: 'geekblue', run: 'green', boxing: 'volcano', functional: 'purple',
  cardio: 'magenta', warmup: 'gold', mobility: 'cyan', other: 'default' }
export const statusNames = { planned: 'Запланирована', active: 'В процессе', completed: 'Завершена', missed: 'Пропущена', cancelled: 'Отменена' }
const statusColors = { planned: 'processing', active: 'geekblue', completed: 'success', missed: 'error', cancelled: 'default' }
export const metricNames: Record<Metric | 'sets', string> = { weight: 'Вес', reps: 'Повторения', seconds: 'Время, с',
  distance: 'Дистанция', rounds: 'Раунды', pace: 'Темп', speed: 'Скорость', intervals: 'Интервалы', pulse: 'Пульс',
  intensity: 'Интенсивность (1–10)', roundSeconds: 'Раунд, с', restSeconds: 'Отдых, с', sets: 'Подходы' }
export const options = <T extends string>(labels: Record<T, string>) =>
  Object.entries<string>(labels).map(([value, label]) => ({ value, label })) as { value: T; label: string }[]
export function Sport({ value }: { value: Exercise['sport'] }) {
  return <Tag color={sportColors[value]}>{sportNames[value]}</Tag>
}
export function WorkoutStatus({ row }: { row: Workout }) {
  return <Tag color={statusColors[row.status]}>{statusNames[row.status]}</Tag>
}
export function useData<T>(path: string) {
  const runtime = useRuntime()
  return useQuery({ queryKey: [...key, path], queryFn: () => runtime.request<T>(root + path),
    refetchInterval: path === 'notices' ? 30_000 : undefined })
}
export function DataState({ query }: { query: { isPending: boolean; error: Error | null; refetch: () => unknown } }) {
  if (query.isPending) return <Loading />
  if (query.error) return <Failure error={query.error} retry={() => { void query.refetch() }} />
  return null
}
export function Empty({ text }: { text: string }) { return <EmptyState text={text} /> }
export function usePrefs() {
  const result = useData<Settings>('preferences')
  return { ...result, prefs: result.data ?? defaults }
}
export async function request<T>(runtime: Runtime, path: string, method: 'PUT' | 'POST', input: unknown): Promise<T> {
  const json = JSON.stringify(input)
  if (new TextEncoder().encode(json).length < 30_000) return runtime.request<T>(root + path, method, input)
  const upload = crypto.randomUUID()
  const chunks = json.match(/[\s\S]{1,1700}/gu) ?? []
  for (const [position, content] of chunks.entries()) {
    await runtime.request(root + 'uploads/' + upload, 'PUT', { position, content })
  }
  return runtime.request<T>(root + path, method, { upload, parts: chunks.length })
}
export function useWrite<T = unknown, Input = unknown>(path: string, method: 'PUT' | 'POST' = 'PUT') {
  const runtime = useRuntime()
  const client = useQueryClient()
  const { message } = App.useApp()
  return useMutation({
    mutationFn: (input: Input) => request<T>(runtime, path, method, input),
    onSuccess: () => { void client.invalidateQueries({ queryKey: key }) },
    onError: error => { void message.error(error.message) },
  })
}
export function download(file: string, value: unknown) {
  const url = URL.createObjectURL(new Blob([JSON.stringify(value, null, 2)], { type: 'application/json' }))
  const anchor = document.createElement('a')
  anchor.href = url
  anchor.download = file
  anchor.click()
  setTimeout(() => URL.revokeObjectURL(url), 1000)
}
export function parseVideo(input: string) {
  const trimmed = input.trim()
  if (!trimmed || /^[\w-]{11}$/.test(trimmed)) return trimmed || undefined
  const url = new URL(trimmed)
  if (url.protocol !== 'https:') throw new Error('Укажите HTTPS-ссылку YouTube')
  if (url.hostname === 'youtu.be') return url.pathname.slice(1)
  if (['youtube.com', 'www.youtube.com', 'www.youtube-nocookie.com', 'm.youtube.com'].includes(url.hostname))
    return url.searchParams.get('v') ?? url.pathname.match(/^\/(embed|shorts)\/([\w-]{11})$/)?.[2]
      ?? (() => { throw new Error('Укажите ссылку на видео YouTube') })()
  throw new Error('Укажите ссылку на видео YouTube')
}
export const unit = (metric: Metric | 'sets', prefs: Settings) =>
  ({ weight: prefs.units === 'metric' ? 'кг' : 'фунт', distance: prefs.units === 'metric' ? 'км' : 'ми',
    pace: prefs.units === 'metric' ? 'с/км' : 'с/ми', speed: prefs.units === 'metric' ? 'км/ч' : 'ми/ч' } as Partial<Record<Metric | 'sets', string>>)[metric]
const factors = { weight: 2.20462262, distance: 0.621371192, speed: 0.621371192, pace: 1.609344 }
export function factor(metric: Metric | 'sets', prefs: Settings) {
  return prefs.units === 'imperial' && metric in factors ? factors[metric as keyof typeof factors] : 1
}
export function fieldsFor(exercise: Exercise, actual: boolean): (Metric | 'sets')[] {
  if (exercise.loadKind === 'static') return actual ? exercise.metrics : ['sets', ...exercise.metrics]
  if (exercise.loadKind === 'bodyweight' && exercise.sport === 'strength') {
    const metrics = exercise.metrics.filter(metric => metric !== 'reps' && (!actual || metric !== 'weight'))
    return actual ? metrics : ['sets', 'reps', ...metrics]
  }
  if (exercise.sport === 'strength') return actual ? ['weight', 'restSeconds'] : ['sets', 'reps', 'weight', 'restSeconds']
  return exercise.metrics
}
export function Numbers({ fields, value, onChange, prefs, large }: {
  fields: (Metric | 'sets')[]; value: Plan; onChange: (value: Plan) => void; prefs: Settings; large?: boolean
}) {
  return <div className="traning-fields">{fields.map(metric => {
    const ratio = factor(metric, prefs)
    const label = [metricNames[metric], unit(metric, prefs)].filter(Boolean).join(', ')
    const decimal = ['weight', 'distance', 'speed', 'pace'].includes(metric)
    const displayed = value[metric] === undefined ? null : Number((value[metric]! * ratio).toFixed(2))
    const min = metric === 'pulse' ? 20 : metric === 'intensity' ? 1 : ['distance', 'pace', 'speed'].includes(metric) ? 0.01 : 0
    const max = metric === 'pulse' ? 300 : metric === 'intensity' ? 10 : 2_147_483_647
    return <label key={metric}>{label}<InputNumber aria-label={label} value={displayed} min={min} max={max}
      size={large ? 'large' : 'middle'} precision={decimal ? 2 : 0} step={metric === 'weight' ? 2.5 : 1}
      inputMode={decimal ? 'decimal' : 'numeric'}
      onChange={number => onChange({ ...value, [metric]: number === null ? undefined : number / ratio })} /></label>
  })}</div>
}
export function planSummary(plan: Plan, prefs: Settings) {
  return (['sets', ...metrics] as const).flatMap(metric => plan[metric] === undefined ? [] :
    [metricNames[metric] + ' ' + Number((plan[metric]! * factor(metric, prefs)).toFixed(2)) + (unit(metric, prefs) ? ' ' + unit(metric, prefs) : '')]).join(' · ')
}
