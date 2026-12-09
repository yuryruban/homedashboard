import { useDeferredValue, useMemo, useState } from 'react'
import type { CSSProperties } from 'react'
import { Button, Checkbox, Flex, Select, Tag, Typography, theme } from 'antd'
import { PictureOutlined } from '@ant-design/icons'
import { history } from '../calculations'
import { matchesMuscle, muscleGroup, muscleName, muscleTree, quickMuscles, sportCategories } from '../classification'
import { metrics } from '../contracts'
import type { Exercise, Metric, Workout } from '../contracts'
import { metricNames, options, sportNames } from './shared'
import { normal } from './template-tools'
import mapImage from './media/anatomy-map.webp'
import './exercise-library.css'

export const kinds = { compound: 'Базовое', isolation: 'Изолированное', endurance: 'Выносливость', skill: 'Техника', stretch: 'Растяжка' }
export const difficulties = { easy: 'Простое', medium: 'Среднее', hard: 'Сложное', expert: 'Очень сложное' }
export const sportsNav = { all: 'Все', strength: 'Силовые', run: 'Бег', boxing: 'Бокс', cardio: 'Кардио',
  functional: 'Функциональные', mobility: 'Растяжка и мобильность' } as const
const urls = import.meta.glob<string>('./media/*.{jpg,webp}', { eager: true, query: '?url', import: 'default' })
export function photoUrl(image: string) {
  if (image.startsWith('data:image/')) return image
  if (/^https:\/\/raw\.githubusercontent\.com\/MarvinNazari\/exercise-images\/main\/images\/[a-z0-9-]+\/(start|end|mid|hold)\.webp$/.test(image)) return image
  if (!image.startsWith('/traning-media/')) return undefined
  return urls['./media/' + image.slice('/traning-media/'.length)]
}
export const hasPhoto = (item: Exercise) => !!(item.image && photoUrl(item.image))
export const isBuiltin = (id: string) => id.startsWith('f60a0f00-6830-44c9-9000-')
export const labelsOptions = (values: string[]) => [...new Set(values.map(muscleName).filter(Boolean))]
  .sort((a, b) => a.localeCompare(b, 'ru')).map(value => ({ value, label: value }))
export const metricOptions = metrics.map(value => ({ value, label: metricNames[value] }))
export const sortLabels = { name: 'По названию', popular: 'По использованию', last: 'По последнему выполнению',
  created: 'По дате добавления', difficulty: 'По сложности', growth: 'По потенциалу роста' } as const
export type Filters = {
  q: string; sport?: Exercise['sport'] | 'all'; muscles?: string[]; includeSecondary?: boolean; category?: string
  kind?: Exercise['kind']; equipment?: string; difficulty?: Exercise['difficulty']; growth?: number
  metric?: Metric; photo?: 'yes' | 'no'; video?: 'yes' | 'no'; favorite?: boolean
}
export const initialFilters: Filters = { q: '' }

export function exerciseSearchText(item: Exercise) {
  return normal([item.name, ...(item.aliases ?? []), ...item.primary.flatMap(value => [value, muscleName(value), muscleGroup(value)]),
    ...item.secondary.flatMap(value => [value, muscleName(value), muscleGroup(value)]), ...item.equipment, ...(item.tags ?? []), item.category || ''].join(' '))
}
export function useExerciseHistory(workouts?: Workout[]) {
  return useMemo(() => {
    const grouped = new Map<string, ReturnType<typeof history>>()
    for (const row of history(workouts ?? [])) {
      const items = grouped.get(row.item.exercise.id) ?? []
      items.push(row)
      grouped.set(row.item.exercise.id, items)
    }
    return grouped
  }, [workouts])
}
type Usage = ReturnType<typeof useExerciseHistory>
export function useLibrary(rows: Exercise[] | undefined, filters: Filters, usage: Usage,
  tab: 'all' | 'favorite' | 'recent' | 'mine' | 'archive' = 'all', sort: keyof typeof sortLabels = 'name') {
  const q = useDeferredValue(filters.q)
  return useMemo(() => (rows ?? []).filter(item => {
    if (item.archived !== (tab === 'archive') || tab === 'favorite' && !item.favorite || tab === 'mine' && isBuiltin(item.id)) return false
    const latest = usage.get(item.id)?.[0]?.workout.startsAt
    if (tab === 'recent' && (!latest || Date.parse(latest) < Date.now() - 30 * 86_400_000)) return false
    if (filters.sport && filters.sport !== 'all' && item.sport !== filters.sport &&
        !(filters.sport === 'mobility' && item.sport === 'warmup')) return false
    if (filters.muscles?.length && !filters.muscles.some(label =>
      matchesMuscle(label, filters.includeSecondary ? [...item.primary, ...item.secondary] : item.primary, item))) return false
    if (filters.category && item.category !== filters.category || filters.kind && item.kind !== filters.kind ||
        filters.equipment && !item.equipment.includes(filters.equipment) || filters.difficulty && item.difficulty !== filters.difficulty ||
        filters.growth && item.growth !== filters.growth || filters.metric && !item.metrics.includes(filters.metric) ||
        filters.photo && hasPhoto(item) !== (filters.photo === 'yes') ||
        filters.video && !!item.video !== (filters.video === 'yes') || filters.favorite && !item.favorite) return false
    const text = exerciseSearchText(item)
    return normal(q).split(/\s+/).every(word => text.includes(word))
  }).sort((a, b) => {
    const date = (value?: string) => value ? Date.parse(value) : 0
    const aUse = usage.get(a.id)
    const bUse = usage.get(b.id)
    const pin = tab !== 'archive' && (a.pinRank != null || b.pinRank != null) ?
      (a.pinRank ?? Infinity) - (b.pinRank ?? Infinity) : 0
    const comparison = sort === 'popular' ? (bUse?.length ?? 0) - (aUse?.length ?? 0)
      : sort === 'last' ? date(bUse?.[0]?.workout.startsAt) - date(aUse?.[0]?.workout.startsAt)
      : sort === 'created' ? date(b.createdAt) - date(a.createdAt)
      : sort === 'difficulty' ? Object.keys(difficulties).indexOf(a.difficulty) - Object.keys(difficulties).indexOf(b.difficulty)
      : sort === 'growth' ? (b.growth ?? 0) - (a.growth ?? 0) : 0
    return pin || comparison || a.name.localeCompare(b.name, 'ru')
  }), [rows, filters, q, usage, tab, sort])
}

export function useLibraryTheme() {
  const { token } = theme.useToken()
  return { '--lib-pane': token.colorBgContainer, '--lib-line': token.colorBorderSecondary, '--lib-tint': token.colorPrimaryBg,
    '--lib-muted': token.colorTextSecondary, '--lib-accent': token.colorPrimary, '--lib-bg': token.colorBgLayout } as CSSProperties
}
export function ExercisePhoto({ value, compact }: { value: Exercise; compact?: boolean }) {
  const [failed, setFailed] = useState<string>()
  const src = value.image && photoUrl(value.image)
  const className = compact ? 'exercise-thumb' : 'exercise-photo'
  return src && failed !== src ? <img className={className} src={src} alt={compact ? '' : value.name} loading="lazy" onError={() => setFailed(src)} /> :
    <span className={className + ' exercise-photo-missing'}><PictureOutlined />{!compact && <span>Требуется изображение</span>}</span>
}
export function MuscleTags({ value, compact }: { value: Exercise; compact?: boolean }) {
  return <div className="exercise-muscle-tags">
    {[...new Set(value.primary.map(muscleName))].map(muscle => <Tag key={muscle} color="blue">{muscle}</Tag>)}
    {!!value.secondary.length && <Typography.Text type="secondary" title="Дополнительные мышцы">
      {compact ? '' : 'Доп. · '}{[...new Set(value.secondary.map(muscleName))].join(', ')}
    </Typography.Text>}
  </div>
}
const regions: [string, number, number, number, string][] = [
  ['Грудь', 26.8, 23, 12, 'спереди'], ['Плечи', 20, 21, 9, 'спереди'], ['Бицепс', 18.2, 30, 9, 'спереди'],
  ['Предплечья', 14.9, 40, 11, 'спереди'], ['Пресс и кор', 26.8, 34, 11, 'спереди'], ['Квадрицепсы', 22.5, 53, 13, 'спереди'],
  ['Спина', 73.1, 25, 15, 'сзади'], ['Трицепс', 81.5, 31, 10, 'сзади'], ['Ягодицы', 73.1, 45, 14, 'сзади'],
  ['Задняя поверхность бедра', 77, 56, 13, 'сзади'], ['Икры', 77.7, 74, 12, 'сзади'],
]
export function MuscleMap({ selected, secondary = [], onChange }: { selected: string[]; secondary?: string[]; onChange?: (values: string[]) => void }) {
  return <div className="exercise-map">
    <div className="exercise-map-art">
      <img src={mapImage} alt="Схема мышц спереди и сзади" />
      {regions.map(([name, x, y, size, side]) => {
        const primary = matchesMuscle(name, selected)
        const support = !primary && matchesMuscle(name, secondary)
        if (!onChange && !primary && !support) return null
        const toggle = () => onChange?.(selected.includes(name) ? selected.filter(value => value !== name) : [...selected, name])
        return onChange ? <button key={name} type="button" className="exercise-map-region" aria-label={name + ' · ' + side}
          title={name} aria-pressed={primary} onClick={toggle} style={{ left: x + '%', top: y + '%', width: size + '%' }} /> :
          <span key={name} className="exercise-map-region" data-highlight={primary ? 'main' : 'secondary'}
            title={name} style={{ left: x + '%', top: y + '%', width: size + '%' }} />
      })}
    </div>
    <Flex justify="space-around"><Typography.Text type="secondary">Спереди</Typography.Text><Typography.Text type="secondary">Сзади</Typography.Text></Flex>
  </div>
}
export function ExerciseCategories({ filters, onChange }: { filters: Filters; onChange: (filters: Filters) => void }) {
  const categories = filters.sport && filters.sport !== 'all' ? sportCategories[filters.sport] : undefined
  const showMuscles = !filters.sport || ['all', 'strength', 'functional'].includes(filters.sport)
  return <div className="exercise-categories">
    {categories?.map(value => <button key={value} type="button" aria-pressed={filters.category === value}
      onClick={() => onChange({ ...filters, category: filters.category === value ? undefined : value })}>{value}</button>)}
    {showMuscles && quickMuscles.map(value => <button key={value} type="button" aria-pressed={!!filters.muscles?.includes(value)}
      onClick={() => onChange({ ...filters, muscles: filters.muscles?.includes(value)
        ? filters.muscles.filter(label => label !== value) : [...(filters.muscles ?? []), value] })}>{value}</button>)}
  </div>
}
export function ExerciseFilters({ rows, filters, onChange, reset }: {
  rows: Exercise[]; filters: Filters; onChange: (value: Filters) => void; reset: () => void
}) {
  const booleanOptions = [{ value: 'yes', label: 'Есть' }, { value: 'no', label: 'Нет' }] as const
  const allMuscles = [...Object.entries(muscleTree).flatMap(([parent, children]) => [parent, ...children]),
    ...rows.flatMap(item => [...item.primary, ...item.secondary])]
  return <div className="exercise-filter-body">
    <MuscleMap selected={filters.muscles ?? []} onChange={muscles => onChange({ ...filters, muscles })} />
    <div className="exercise-filter-grid">
      <label>Вид спорта<Select aria-label="Вид спорта в фильтрах" value={filters.sport} allowClear options={[{ value: 'all', label: 'Все' }, ...options(sportNames)]}
        onChange={sport => onChange({ ...filters, sport, category: undefined })} /></label>
      <label>Группы мышц<Select aria-label="Группы мышц в фильтрах" mode="multiple" value={filters.muscles} options={labelsOptions(allMuscles)}
        optionFilterProp="label" onChange={muscles => onChange({ ...filters, muscles })} /></label>
      <label>Оборудование<Select aria-label="Оборудование в фильтрах" showSearch optionFilterProp="label" allowClear value={filters.equipment} options={labelsOptions(rows.flatMap(item => item.equipment))}
        onChange={equipment => onChange({ ...filters, equipment })} /></label>
      <label>Тип<Select allowClear value={filters.kind} options={options(kinds)} onChange={kind => onChange({ ...filters, kind })} /></label>
      <label>Сложность<Select allowClear value={filters.difficulty} options={options(difficulties)}
        onChange={difficulty => onChange({ ...filters, difficulty })} /></label>
      <label>Потенциал роста<Select allowClear value={filters.growth} options={[1, 2, 3, 4, 5].map(value => ({ value, label: String(value) }))}
        onChange={growth => onChange({ ...filters, growth })} /></label>
      <label>Тип результата<Select allowClear value={filters.metric} options={metricOptions} onChange={metric => onChange({ ...filters, metric })} /></label>
      <label>Изображение<Select<'yes' | 'no'> allowClear value={filters.photo} options={[...booleanOptions]} onChange={photo => onChange({ ...filters, photo })} /></label>
      <label>Видео<Select<'yes' | 'no'> allowClear value={filters.video} options={[...booleanOptions]} onChange={video => onChange({ ...filters, video })} /></label>
    </div>
    <Flex gap={8} wrap>
      <Checkbox checked={filters.includeSecondary} onChange={event => onChange({ ...filters, includeSecondary: event.target.checked })}>Учитывать дополнительные мышцы</Checkbox>
      <Checkbox checked={filters.favorite} onChange={event => onChange({ ...filters, favorite: event.target.checked })}>Только избранные</Checkbox>
      <Button size="small" onClick={reset}>Сбросить фильтры</Button>
    </Flex>
  </div>
}

