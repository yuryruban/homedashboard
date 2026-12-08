import { useDeferredValue, useMemo } from 'react'
import type { CSSProperties } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { App, Button, Dropdown, Flex, Input, Segmented, Select, Tabs, Tag, Typography, theme } from 'antd'
import { AppstoreOutlined, BarsOutlined, CalendarOutlined, DeleteOutlined, EditOutlined, MoreOutlined, PlayCircleOutlined, PlusOutlined,
  PushpinFilled, StarFilled, StarOutlined } from '@ant-design/icons'
import { useQueryClient } from '@tanstack/react-query'
import { useRuntime } from '../../../packages/ui/runtime'
import { localDate } from '../calculations'
import type { Exercise, Template, Workout } from '../contracts'
import { DragHandle, reorder } from './routine-controls'
import { DataState, Empty, Screen, Sport, key, options, root, sportNames, useData, usePrefs, useWrite } from './shared'
import { copyTemplate, fromTemplate, muscles, normal, summarize, templateUsage, useStored } from './template-tools'
import type { Saved } from './calendar'

const tabs = { all: 'Все шаблоны', favorites: 'Избранное', recent: 'Недавно использованные', archive: 'Архив' }
const sorting = { name: 'По названию', created: 'По дате создания', last: 'По последнему использованию', count: 'По частоте использования' }
const durations = [{ value: 'short', label: 'До 30 минут' }, { value: 'medium', label: '30–60 минут' }, { value: 'long', label: 'Больше 60 минут' }]
type Filters = { tab: keyof typeof tabs; view: 'cards' | 'list'; q: string; sort: keyof typeof sorting
  sport?: Exercise['sport']; muscle?: string; duration?: string }
const defaults: Filters = { tab: 'all', view: 'cards', q: '', sort: 'name' }

export function TemplatesPage() {
  const { token } = theme.useToken()
  const { modal, message } = App.useApp()
  const { prefs } = usePrefs()
  const navigate = useNavigate()
  const runtime = useRuntime()
  const queryClient = useQueryClient()
  const [filters, setFilters] = useStored('traning.templates.filters', defaults)
  const search = useDeferredValue(filters.q)
  const templates = useData<Template[]>('templates')
  const workouts = useData<Workout[]>('workouts')
  const save = useWrite<Template>('templates')
  const start = useWrite<Saved, Workout>('workouts')
  const ranks = useWrite('template-pins')
  const usage = useMemo(() => templateUsage(workouts.data ?? []), [workouts.data])
  const all = templates.data ?? []
  const pinned = all.filter(row => row.pinRank != null && !row.archived).sort((a, b) => a.pinRank! - b.pinRank! || a.id.localeCompare(b.id))
  const recentSince = Date.now() - 30 * 86_400_000
  const muscleOptions = Array.from(new Set(all.flatMap(row => row.items.flatMap(item => muscles(item.exercise)))))
    .sort((a, b) => a.localeCompare(b, 'ru')).map(value => ({ label: value, value }))
  const rows = all.filter(row => {
    if (row.archived !== (filters.tab === 'archive')) return false
    if (filters.tab === 'favorites' && !row.favorite) return false
    if (filters.tab === 'recent' && Date.parse(usage.get(row.id)?.last ?? '1970-01-01') < recentSince) return false
    if (filters.sport && row.sport !== filters.sport) return false
    if (filters.duration === 'short' && row.minutes >= 30 || filters.duration === 'medium' && (row.minutes < 30 || row.minutes > 60)
        || filters.duration === 'long' && row.minutes <= 60) return false
    if (filters.muscle && !row.items.some(item => muscles(item.exercise).includes(filters.muscle!))) return false
    const text = normal([row.name, row.description, ...row.items.map(item => item.exercise.name)].join(' '))
    return normal(search).split(/\s+/).every(word => text.includes(word))
  }).sort((a, b) => {
    if (filters.tab !== 'archive' && (a.pinRank != null || b.pinRank != null))
      return (a.pinRank ?? Infinity) - (b.pinRank ?? Infinity) || a.id.localeCompare(b.id)
    const aUse = usage.get(a.id)
    const bUse = usage.get(b.id)
    const date = (value?: string) => value ? Date.parse(value) : 0
    const score = filters.sort === 'created' ? date(b.createdAt) - date(a.createdAt)
      : filters.sort === 'last' ? date(bUse?.last) - date(aUse?.last)
      : filters.sort === 'count' ? (bUse?.count ?? 0) - (aUse?.count ?? 0) : 0
    return score || a.name.localeCompare(b.name, 'ru')
  })
  const editPath = (id?: string) => '/' + root + 'template-builder' + (id ? '?template=' + id : '')
  const calendarPath = (id: string) => '/' + root + 'calendar?template=' + id
  const reRank = (from: string, to: string) => ranks.mutate(reorder(pinned, from, to).map(value => value.id))
  async function preferences(row: Template, changes: Partial<Pick<Template, 'archived' | 'favorite' | 'pinRank'>>) {
    try {
      await runtime.request(root + 'templates/' + row.id + '/preferences', 'PUT', changes)
      void queryClient.invalidateQueries({ queryKey: [...key, 'templates'] })
    } catch (error) { void message.error((error as Error).message) }
  }
  function copy(row: Template) {
    save.mutate(copyTemplate(row), { onSuccess: created => navigate(editPath(created.id)) })
  }
  function remove(row: Template) {
    modal.confirm({
      title: 'Удалить шаблон «' + row.name + '»?',
      content: 'Созданные по нему тренировки и результаты останутся в журнале.',
      okText: 'Удалить', okButtonProps: { danger: true }, cancelText: 'Отмена',
      onOk: async () => {
        await runtime.request(root + 'templates/' + row.id, 'DELETE')
        await queryClient.invalidateQueries({ queryKey: [...key, 'templates'] })
        void message.success('Шаблон удалён')
      },
    })
  }
  return <Screen route="templates" actions={<Button type="primary" icon={<PlusOutlined />} aria-label="Новый шаблон" onClick={() => navigate(editPath())}>Новый шаблон</Button>}>
    <div className="traning-template-library" style={{
      '--work-card': token.colorBgContainer, '--work-border': token.colorBorderSecondary, '--work-soft': token.colorFillQuaternary,
      '--work-primary': token.colorPrimary, '--work-tint': token.colorPrimaryBg, '--work-muted': token.colorTextSecondary,
    } as CSSProperties}>
      <div className="traning-library-controls">
        <Input.Search allowClear aria-label="Поиск шаблонов" placeholder="Название, описание или упражнение"
          value={filters.q} onChange={event => setFilters({ ...filters, q: event.target.value })} />
        <Select allowClear placeholder="Вид спорта" aria-label="Фильтр по виду спорта" value={filters.sport}
          options={options(sportNames)} onChange={sport => setFilters({ ...filters, sport })} />
        <Select showSearch optionFilterProp="label" allowClear placeholder="Группы мышц" aria-label="Фильтр по мышцам" value={filters.muscle}
          options={muscleOptions} onChange={muscle => setFilters({ ...filters, muscle })} />
        <Select allowClear placeholder="Длительность" aria-label="Фильтр по длительности" value={filters.duration}
          options={durations} onChange={duration => setFilters({ ...filters, duration })} />
        <Select aria-label="Сортировка шаблонов" value={filters.sort} options={options(sorting)} onChange={sort => setFilters({ ...filters, sort })} />
        <Segmented<Filters['view']> aria-label="Вид каталога" value={filters.view} onChange={view => setFilters({ ...filters, view })} options={[
          { value: 'cards', icon: <AppstoreOutlined />, label: 'Карточки' }, { value: 'list', icon: <BarsOutlined />, label: 'Список' },
        ]} />
      </div>
      <Tabs activeKey={filters.tab} onChange={tab => setFilters({ ...filters, tab: tab as keyof typeof tabs,
        sort: tab === 'recent' ? 'last' : filters.sort })}
        items={options(tabs).map(({ value, label }) => ({ key: value, label }))} />
      <DataState query={templates} /><DataState query={workouts} />
      {templates.data && !rows.length && <Empty text={all.length ? 'Шаблоны не найдены' : 'Шаблонов пока нет'} />}
      <div className={'traning-library-grid view-' + filters.view}>{rows.map(row => {
        const summary = summarize(row.items)
        const used = usage.get(row.id)
        const index = pinned.findIndex(value => value.id === row.id)
        return <article key={row.id} className="traning-template-card" data-traning-drop={index >= 0 ? row.id : undefined} data-traning-scope="template-pins">
          <Flex className="traning-template-heading" gap={6} align="start">
            {index >= 0 && <DragHandle scope="template-pins" label={'Перетащить закреплённый шаблон: ' + row.name} onDrop={target => reRank(row.id, target)} />}
            <Link className="traning-template-title" to={editPath(row.id)}>{row.name}</Link>
            {index >= 0 && <PushpinFilled className="traning-pin-mark" title="Закреплён" />}
            <Button type="text" size="small" title={row.favorite ? 'Убрать из избранного' : 'В избранное'}
              aria-label={(row.favorite ? 'Убрать из избранного: ' : 'В избранное: ') + row.name}
              icon={row.favorite ? <StarFilled /> : <StarOutlined />} onClick={() => void preferences(row, { favorite: !row.favorite })} />
            <Dropdown trigger={['click']} menu={{ items: [
              { key: 'edit', label: 'Редактировать', icon: <EditOutlined /> },
              { key: 'copy', label: 'Копировать' },
              { key: 'pin', label: row.pinRank == null ? 'Закрепить' : 'Открепить', disabled: row.archived },
              ...(index < 0 ? [] : [
                { key: 'up', label: 'Поднять закреплённый', disabled: index < 1 },
                { key: 'down', label: 'Опустить закреплённый', disabled: index === pinned.length - 1 },
              ]),
              { key: 'archive', label: row.archived ? 'Восстановить из архива' : 'Архивировать' },
              { key: 'delete', label: 'Удалить', icon: <DeleteOutlined />, danger: true },
            ], onClick: ({ key }) => {
              if (key === 'edit') navigate(editPath(row.id))
              if (key === 'copy') copy(row)
              if (key === 'pin') void preferences(row, { pinRank: row.pinRank == null ?
                all.reduce((max, value) => Math.max(max, value.pinRank ?? -1), -1) + 1 : null })
              if (key === 'up' || key === 'down') reRank(row.id, pinned[index + (key === 'up' ? -1 : 1)].id)
              if (key === 'archive') void preferences(row, { archived: !row.archived })
              if (key === 'delete') remove(row)
            } }}><Button type="text" size="small" aria-label={'Действия с шаблоном: ' + row.name} icon={<MoreOutlined />} /></Dropdown>
          </Flex>
          <Flex className="traning-template-meta" align="center" wrap gap={3}>
            <Sport value={row.sport} />
            <Typography.Text type="secondary">{row.minutes} мин · {row.items.length} упр.{summary.sets ? ' · ' + summary.sets + ' подх.' : ''}</Typography.Text>
          </Flex>
          {summary.load.length > 0 && <div className="traning-muscle-tags">
            {summary.load.slice(0, 4).map(([muscle]) => <Tag color="blue" key={muscle}>{muscle}</Tag>)}
          </div>}
          {!!row.items.length && <details className="traning-template-items">
            <summary>{row.items.slice(0, 3).map(item => item.exercise.name).join(' · ')}
              {row.items.length > 3 && ' · +' + (row.items.length - 3)}</summary>
            <ol>{row.items.map(item => <li key={item.id}>{item.exercise.name}</li>)}</ol>
          </details>}
          <Typography.Text className="traning-template-last" type="secondary">
            {used ? 'Использован ' + localDate(used.last, prefs.timeZone) + ' · ' + used.count + ' раз' : 'Ещё не использован'}
          </Typography.Text>
          {!row.archived && <Flex className="traning-template-actions" gap={6} wrap>
            <Button size="small" type="primary" icon={<PlayCircleOutlined />} aria-label="Начать" loading={start.isPending && start.variables?.templateId === row.id}
              disabled={start.isPending} onClick={() => start.mutate(fromTemplate(row), {
                onSuccess: ({ workout }) => navigate('/' + root + 'calendar?workout=' + workout.id),
              })}>Начать</Button>
            <Button size="small" icon={<CalendarOutlined />} aria-label="Запланировать" onClick={() => navigate(calendarPath(row.id))}>Запланировать</Button>
            <Button size="small" type="text" icon={<EditOutlined />} aria-label={'Редактировать ' + row.name} onClick={() => navigate(editPath(row.id))} />
          </Flex>}
        </article>
      })}</div>
    </div>
  </Screen>
}
