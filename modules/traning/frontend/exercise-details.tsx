import { useMemo, useState } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import { Button, Card, Collapse, Drawer, Flex, Tag, Typography, theme } from 'antd'
import { CalendarOutlined, EditOutlined, PlusOutlined, StarFilled, StarOutlined } from '@ant-design/icons'
import { localDate } from '../calculations'
import type { Exercise, Metric, Workout } from '../contracts'
import { DataState, Empty, Screen, Sport, metricNames, planSummary, root, unit, factor, useData, usePrefs, useWrite } from './shared'
import { ExercisePhoto, MuscleMap, MuscleTags, difficulties, kinds, photoUrl, useExerciseHistory, useLibraryTheme } from './exercise-library'

export function ExerciseDetails({ value, close }: { value?: Exercise; close: () => void }) {
  return <Drawer open={!!value} title={value?.name} onClose={close} destroyOnHidden size="min(650px, 100vw)">
    {value && <ExerciseDetailsBody key={value.id} value={value} />}
  </Drawer>
}
export function ExerciseDetailsBody({ value, full }: { value: Exercise; full?: boolean }) {
  const [playing, setPlaying] = useState(false)
  const colors = useLibraryTheme()
  const technique = [
    ['Исходное положение', value.setup], ['Последовательность движений', value.technique],
    ['Дыхание', value.breathing], ['Распространённые ошибки', value.mistakes],
  ] as const
  return <div className={'exercise-library exercise-detail ' + (full ? 'exercise-detail-full' : '')} style={colors}>
    <section className="exercise-detail-overview">
      <div className="exercise-detail-media">
        <ExercisePhoto value={value} />
        {value.imageSource
          ? <a className="exercise-credit" href={value.imageSource} target="_blank" rel="noreferrer">{value.credit || 'Источник изображения'}</a>
          : value.credit && <Typography.Text className="exercise-credit" type="secondary">{value.credit}</Typography.Text>}
        {value.image && !photoUrl(value.image) && <a href={value.image} target="_blank" rel="noreferrer">Открыть исходное изображение</a>}
        {!!value.gallery?.length && <div className="exercise-gallery">{value.gallery.map((item, index) =>
          photoUrl(item) && <img key={index} src={photoUrl(item)} loading="lazy" alt={value.name + ' · фото ' + (index + 2)} />)}</div>}
      </div>
      <div className="exercise-detail-summary">
        <Flex wrap gap={4}><Sport value={value.sport} /><Tag>{kinds[value.kind]}</Tag><Tag>{difficulties[value.difficulty]}</Tag>
          {value.category && <Tag>{value.category}</Tag>}{value.archived && <Tag>Архив</Tag>}</Flex>
        {!!value.aliases?.length && <Typography.Text type="secondary">{value.aliases.join(' · ')}</Typography.Text>}
        {value.description && <Typography.Paragraph>{value.description}</Typography.Paragraph>}
        <div><Typography.Text strong>Оборудование</Typography.Text><div>{value.equipment.join(', ') || 'Без оборудования'}</div></div>
        <div><Typography.Text strong>Работающие мышцы</Typography.Text><MuscleTags value={value} /></div>
        {!!(value.suggestedSets || value.suggestedReps || value.restSeconds) && <div><Typography.Text strong>Рекомендации</Typography.Text>
          <div>{[value.suggestedSets && value.suggestedSets + ' подх.', value.suggestedReps && value.suggestedReps + ' повт.', value.restSeconds && 'Отдых ' + value.restSeconds + ' с'].filter(Boolean).join(' · ')}</div></div>}
        {value.growth !== undefined && value.sport === 'strength' && <Typography.Text>Потенциал роста {value.growth}/5 · справочная оценка</Typography.Text>}
        {value.benefit && <Typography.Paragraph>{value.benefit}</Typography.Paragraph>}
        {!!value.tags?.length && <Flex wrap>{value.tags.map(tag => <Tag key={tag}>{tag}</Tag>)}</Flex>}
      </div>
    </section>
    {!!value.primary.length && <Collapse size="small" items={[{ key: 'muscles', label: 'Анатомическая схема', children:
      value.muscleImage && photoUrl(value.muscleImage) ? <img src={photoUrl(value.muscleImage)} alt="Работающие мышцы" className="exercise-muscle-image" loading="lazy" /> :
        <MuscleMap selected={value.primary} secondary={value.secondary} /> }]} />}
    {(technique.some(([, text]) => text) || value.video) && <section className="exercise-detail-section">
      <Typography.Title level={4}>Техника выполнения</Typography.Title>
      {technique.map(([label, text]) => text && <div key={label}>
        <Typography.Text strong>{label}</Typography.Text><Typography.Paragraph style={{ whiteSpace: 'pre-line' }}>{text}</Typography.Paragraph>
      </div>)}
      {value.video && <Flex gap={8} vertical>
        {playing ? <iframe className="traning-video" title={'Техника: ' + value.name}
          src={'https://www.youtube-nocookie.com/embed/' + value.video + '?autoplay=1'} allow="autoplay; fullscreen; encrypted-media"
          allowFullScreen referrerPolicy="strict-origin-when-cross-origin" /> :
          <Button onClick={() => setPlaying(true)}>Воспроизвести видео</Button>}
        <a href={'https://www.youtube.com/watch?v=' + value.video} target="_blank" rel="noreferrer">Открыть на YouTube</a>
      </Flex>}
      {value.source && <a href={value.source} target="_blank" rel="noreferrer">Справочный источник</a>}
    </section>}
    {full && <ExerciseResults value={value} />}
  </div>
}

function ExerciseResults({ value }: { value: Exercise }) {
  const workouts = useData<Workout[]>('workouts')
  const prefs = usePrefs()
  const { token } = theme.useToken()
  const usage = useExerciseHistory(workouts.data).get(value.id)
  const rows = usage ?? []
  const { averageDays, timeZone } = prefs.prefs
  const filters = ['weight', 'distance', 'reps', 'seconds', 'rounds', 'speed', 'pace'] as const
  const preferred = filters.find(key => rows.some(row => row.values[key] > 0))
  const [selected, setSelected] = useState<number>()
  const recent = useMemo(() => (usage ?? []).filter(row => Date.parse(row.workout.startsAt) >= Date.now() - averageDays * 86_400_000), [usage, averageDays])
  const graph = preferred ? rows.filter(row => row.values[preferred] > 0).slice(0, 12).reverse() : []
  const max = preferred ? Math.max(1, ...graph.map(row => row.values[preferred])) : 1
  const label = (key: Metric, number: number) => (number * factor(key, prefs.prefs)).toLocaleString('ru', { maximumFractionDigits: 1 }) +
    (unit(key, prefs.prefs) ? ' ' + unit(key, prefs.prefs) : '')
  return <section className="exercise-detail-section exercise-results">
    <Flex align="center" justify="space-between" gap={8} wrap>
      <Typography.Title level={4}>Мои результаты</Typography.Title>
      <Link to={'/' + root + 'progress?exercise=' + value.id}>Статистика упражнения</Link>
    </Flex>
    <DataState query={workouts} />
    {workouts.data && !rows.length && <Typography.Text type="secondary">Выполнений пока нет</Typography.Text>}
    {!!rows.length && <div className="exercise-results-summary">
      <div><Typography.Text type="secondary">Выполнений</Typography.Text><strong>{rows.length}</strong></div>
      <div><Typography.Text type="secondary">Последнее выполнение</Typography.Text><strong>{localDate(rows[0].workout.startsAt, timeZone)}</strong>
        <span>{planSummary(rows[0].result.metrics, prefs.prefs) || (rows[0].values.weight ? label('weight', rows[0].values.weight) :
          rows[0].values.reps ? rows[0].values.reps + ' повт.' : '')}</span></div>
      {preferred && <div><Typography.Text type="secondary">Рекорд · {metricNames[preferred]}</Typography.Text>
        <strong>{label(preferred, rows.reduce((best, row) => preferred === 'pace' ?
          row.values.pace > 0 ? Math.min(best, row.values.pace) : best : Math.max(best, row.values[preferred]),
        preferred === 'pace' ? Infinity : 0))}</strong></div>}
      {preferred && <div><Typography.Text type="secondary">Среднее за {averageDays} дн.</Typography.Text>
        <strong>{recent.some(row => row.values[preferred] > 0) ? label(preferred,
          recent.reduce((total, row) => total + row.values[preferred], 0) / recent.filter(row => row.values[preferred] > 0).length) : '—'}</strong></div>}
    </div>}
    {preferred && graph.length > 1 && <div className="exercise-result-bars" aria-label={'Динамика · ' + metricNames[preferred]}>
      {graph.map((row, index) => {
        const detail = localDate(row.workout.startsAt, timeZone) + ' · ' + label(preferred, row.values[preferred])
        return <button key={row.workout.id + row.item.id} type="button" title={detail} aria-label={detail} aria-pressed={selected === index}
          onClick={() => setSelected(index)} style={{ '--result-size': Math.max(8, row.values[preferred] / max * 100) + '%',
            '--result-color': selected === index ? token.colorPrimaryActive : token.colorPrimary } as React.CSSProperties}><span /></button>
      })}
    </div>}
    {preferred && selected !== undefined && graph[selected] && <Typography.Text>{localDate(graph[selected].workout.startsAt, timeZone)} · {label(preferred, graph[selected].values[preferred])}</Typography.Text>}
  </section>
}

export function ExerciseViewPage() {
  const [params] = useSearchParams()
  const id = params.get('exercise')
  const catalog = useData<Exercise[]>('exercises')
  const workouts = useData<Workout[]>('workouts')
  const change = useWrite('exercise-batch')
  const item = catalog.data?.find(value => value.id === id)
  const active = workouts.data?.find(workout => workout.status === 'active')
  return <Screen route="exercise-view" compact actions={<Link to={'/' + root + 'exercises'}>К каталогу</Link>}>
    <DataState query={catalog} />
    {catalog.data && !item && <Empty text="Упражнение не найдено" />}
    {item && <>
      <Card size="small">
        <Flex justify="space-between" gap={10} align="center" wrap>
          <Typography.Title level={2} style={{ margin: 0 }}>{item.name}</Typography.Title>
          <Flex gap={6} wrap>
            <Button aria-label={item.favorite ? 'Убрать из избранного' : 'В избранное'} title="Избранное" icon={item.favorite ? <StarFilled /> : <StarOutlined />}
              loading={change.isPending} onClick={() => change.mutate({ action: 'update', ids: [item.id], changes: { favorite: !item.favorite } })} />
            {!item.archived && <Button type="primary" icon={<CalendarOutlined />} href={'/' + root + 'calendar?exercise=' + item.id}>В тренировку</Button>}
            {!item.archived && active && <Button icon={<PlusOutlined />} href={'/' + root + 'calendar?workout=' + active.id + '&addExercise=' + item.id}>В активную</Button>}
            <Button icon={<EditOutlined />} href={'/' + root + 'exercise-editor?exercise=' + item.id}>Редактировать</Button>
          </Flex>
        </Flex>
      </Card>
      <ExerciseDetailsBody key={item.id} value={item} full />
    </>}
  </Screen>
}

