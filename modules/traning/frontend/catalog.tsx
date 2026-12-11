import { TrainingDialog, TrainingDrawer, TrainingLayout, TrainingMenu, TrainingToolbar } from './layout'
import { useRef, useState } from 'react'
import { useNavigate, useSearchParams } from 'react-router-dom'
import { Alert, App, Badge, Button, Checkbox, Flex, Grid, Input, Modal, Segmented, Select, Tabs, Tag, Typography } from 'antd'
import { AppstoreOutlined, BarsOutlined, FilterOutlined, MoreOutlined, PlusOutlined, PushpinFilled, StarFilled, StarOutlined } from '@ant-design/icons'
import type { Exercise, Workout } from '../contracts'
import { muscleGroup } from '../classification'
import { encodePhoto, VisualMuscles } from './exercise-editor'
import { ExerciseDetails } from './exercise-details'
import { DragHandle, reorder } from './routine-controls'
import { DataState, Empty, Sport, download, options, root, sportNames, useData, useWrite } from './shared'
import { ExerciseCategories, ExerciseFilters, ExercisePhoto, MuscleTags, difficulties, initialFilters, isBuiltin, kinds, labelsOptions,
  metricOptions, photoUrl, sortLabels, sportsNav, useExerciseHistory, useLibrary } from './exercise-library'
import type { Filters } from './exercise-library'
import { useStored } from './template-tools'

export { ExerciseDetails, ExerciseDetailsBody } from './exercise-details'
export { photoUrl, kinds, difficulties as difficulty } from './exercise-library'

const tabs = { all: 'Все упражнения', favorite: 'Избранное', recent: 'Недавно использованные', mine: 'Мои упражнения', archive: 'Архив' } as const
type State = { filters: Filters; view: 'cards' | 'list' | 'groups'; grouping: 'muscle' | 'sport'; tab: keyof typeof tabs; sort: keyof typeof sortLabels }
const baseState: State = { filters: initialFilters, view: 'cards', grouping: 'muscle', tab: 'all', sort: 'name' }
type Review = { count: number; duplicates: string[]; updates: string[]; errors: string[] }
type Batch = { ids: string[]; action: 'update' | 'delete' | 'order'; changes?: { favorite?: boolean; archived?: boolean; pinRank?: number | null; primary?: string[]; category?: string | null } }

async function portablePhotos(rows: Exercise[]) {
  const prepared = new Map<string, Promise<string>>()
  const embed = (value?: string) => {
    if (!value?.startsWith('/traning-media/')) return Promise.resolve(value)
    const url = photoUrl(value)
    if (!url) return Promise.resolve(value)
    let pending = prepared.get(url)
    if (!pending) {
      pending = fetch(url).then(async response => {
        if (!response.ok) throw new Error('Не удалось прочитать локальное изображение')
        const blob = await response.blob()
        return encodePhoto(blob)
      })
      prepared.set(url, pending)
    }
    return pending
  }
  return Promise.all(rows.map(async item => ({
    ...item, image: await embed(item.image), muscleImage: await embed(item.muscleImage),
    gallery: item.gallery && (await Promise.all(item.gallery.map(embed))).filter((value): value is string => !!value),
  })))
}

export function CatalogPage() {
  const desktop = Grid.useBreakpoint().md
  const [params, setParams] = useSearchParams()
  const navigate = useNavigate()
  const catalog = useData<Exercise[]>('exercises')
  const workouts = useData<Workout[]>('workouts')
  const usage = useExerciseHistory(workouts.data)
  const [state, store] = useStored('traning.exercise-library.v2', baseState)
  const [exported, trackExported] = useStored<string[]>('traning.exercise-exported', [])
  const [filtersOpen, setFiltersOpen] = useState(false)
  const [selecting, setSelecting] = useState(false)
  const [selected, setSelected] = useState<string[]>([])
  const [limit, setLimit] = useState(30)
  const [bulk, setBulk] = useState<'category' | 'muscle'>()
  const [category, setCategory] = useState('')
  const [bulkMuscles, setBulkMuscles] = useState<string[]>([])
  const [importing, setImporting] = useState(false)
  const [review, setReview] = useState<{ source: Record<string, unknown>; report: Review }>()
  const [importError, setImportError] = useState('')
  const [updateExisting, setUpdateExisting] = useState(false)
  const input = useRef<HTMLInputElement>(null)
  const batch = useWrite<{ ids: string[] }, Batch>('exercise-batch')
  const preview = useWrite<Review>('catalog-preview', 'POST')
  const load = useWrite<Review>('catalog-import', 'POST')
  const clearCatalog = useWrite<{ count: number }>('catalog-clear', 'POST')
  const { message } = App.useApp()
  const [modal, modalHolder] = Modal.useModal()
  const list = catalog.data ?? []
  const visible = useLibrary(catalog.data, state.filters, usage, state.tab, state.sort)
  const legacy = list.find(item => item.id === params.get('exercise'))
  const pinned = list.filter(item => item.pinRank != null && !item.archived).sort((a, b) => a.pinRank! - b.pinRank! || a.id.localeCompare(b.id))
  const pinnedMax = list.reduce((max, item) => Math.max(max, item.pinRank ?? -1), -1)
  const change = (next: State) => { store(next); setLimit(30) }
  const setFilters = (filters: Filters) => change({ ...state, filters })
  const groupRows = new Map<string, Exercise[]>()
  for (const item of visible.slice(0, limit)) {
    const group = state.view !== 'groups' ? '' : item.pinRank != null && !item.archived ? 'Закреплённые' :
      state.grouping === 'sport' ? sportNames[item.sport] : muscleGroup(item.primary[0] ?? 'Другие упражнения')
    const rows = groupRows.get(group) ?? []
    rows.push(item)
    groupRows.set(group, rows)
  }
  const activeFilters = Object.entries(state.filters).flatMap(([key, value]) => {
    if (key === 'q' || value === 'all' || !value || Array.isArray(value) && !value.length) return []
    return (Array.isArray(value) ? value : [value]).map(value => {
      const label = key === 'sport' ? sportNames[value as Exercise['sport']] : key === 'kind' ? kinds[value as Exercise['kind']] :
        key === 'difficulty' ? difficulties[value as Exercise['difficulty']] : key === 'metric' ? metricOptions.find(item => item.value === value)?.label :
          key === 'growth' ? 'Рост · ' + value : key === 'photo' ? value === 'yes' ? 'С изображением' : 'Без изображения' :
          key === 'video' ? value === 'yes' ? 'С видео' : 'Без видео' : key === 'includeSecondary' ? 'Доп. мышцы' :
          key === 'favorite' ? 'Избранное' : String(value)
      return { field: key as keyof Filters, value, label }
    })
  })
  function update(ids: string[], changes: Batch['changes'], after?: () => void) {
    batch.mutate({ action: 'update', ids, changes }, { onSuccess: () => after?.() })
  }
  function move(from: string, to: string) {
    const reordered = reorder(pinned, from, to)
    if (reordered !== pinned) batch.mutate({ action: 'order', ids: reordered.map(item => item.id) })
  }
  function remove(ids: string[]) {
    modal.confirm({ title: ids.length === 1 ? 'Удалить упражнение?' : 'Удалить упражнения (' + ids.length + ')?',
      content: 'В тренировках сохранятся снимки упражнений, результаты и статистика.', okText: 'Удалить', cancelText: 'Отмена',
      okButtonProps: { danger: true }, onOk: async () => {
        await batch.mutateAsync({ action: 'delete', ids })
        setSelected(value => value.filter(id => !ids.includes(id)))
      } })
  }
  async function exportRows(rows: Exercise[]) {
    try {
      const exercises = await portablePhotos(rows)
      download('exercises-v1.json', { version: 1, exercises })
      trackExported([...new Set([...exported, ...rows.map(item => item.id)])])
      void message.success('Экспортировано упражнений: ' + rows.length)
    } catch (error) { void message.error((error as Error).message) }
  }
  async function importFile(file?: File) {
    if (!file) return
    setReview(undefined); setImportError(''); setUpdateExisting(false)
    try {
      const parsed: unknown = JSON.parse(await file.text())
      const source = (Array.isArray(parsed) ? { version: 1, exercises: parsed } : parsed) as Record<string, unknown>
      const report = await preview.mutateAsync(source)
      setReview({ source, report })
    } catch (error) { setImportError((error as Error).message) }
  }
  const chosen = list.filter(item => selected.includes(item.id))
  const openDetails = (id: string) => navigate('/' + root + 'exercise-view?exercise=' + id)
  const display = <>
    <Select aria-label="Сортировка упражнений" value={state.sort} options={options(sortLabels)} onChange={sort => change({ ...state, sort })} />
    <Segmented<State['view']> aria-label="Режим отображения" value={state.view} onChange={view => change({ ...state, view })} options={[
      { value: 'cards', icon: <AppstoreOutlined />, label: 'Карточки' }, { value: 'list', icon: <BarsOutlined />, label: 'Список' },
      { value: 'groups', label: 'Группы' },
    ]} />
  </>
  return <TrainingLayout route="exercises" actions={
    <Button type="primary" icon={<PlusOutlined />} aria-label="Добавить упражнение"
      onClick={() => navigate('/' + root + 'exercise-editor')}>Добавить упражнение</Button>
  }>
    {modalHolder}
    <div className="exercise-library">
      <TrainingToolbar sticky>
        <Input.Search aria-label="Поиск упражнений" placeholder="Название, мышцы, оборудование или тег" allowClear value={state.filters.q}
          onChange={event => setFilters({ ...state.filters, q: event.target.value })} />
        <Flex gap={5} wrap align="center">
          <Button icon={<FilterOutlined />} aria-label={'Фильтры' + (activeFilters.length ? ' · ' + activeFilters.length : '')} onClick={() => setFiltersOpen(true)}>Фильтры{activeFilters.length ? ' · ' + activeFilters.length : ''}</Button>
          {desktop && display}
          <TrainingMenu label="Действия каталога" menu={{ items: [
            { key: 'choose', label: selecting ? 'Завершить выбор' : 'Выбрать упражнения' },
            { key: 'import', label: 'Импорт JSON' },
            { key: 'all', label: 'Экспорт всего каталога' },
            { key: 'selection', label: 'Экспорт выбранных', disabled: !chosen.length },
            { key: 'mine', label: 'Экспорт моих упражнений' },
            { key: 'favorite', label: 'Экспорт избранного' },
            { key: 'new', label: 'Экспорт новых упражнений' },
            { key: 'clear', label: 'Очистить весь каталог', danger: true, disabled: !catalog.data || !list.length },
          ], onClick: ({ key }) => {
            if (key === 'choose') { setSelecting(!selecting); setSelected([]); return }
            if (key === 'import') { setImporting(true); setReview(undefined); setImportError(''); return }
            if (key === 'clear') {
              modal.confirm({ title: 'Очистить весь каталог упражнений?',
                content: 'Будут удалены все упражнения, включая архивные и встроенные. Снимки упражнений в тренировках и шаблонах, результаты и статистика сохранятся.',
                okText: 'Очистить каталог', cancelText: 'Отмена', okButtonProps: { danger: true },
                onOk: async () => {
                  const result = await clearCatalog.mutateAsync({})
                  setSelected([]); setSelecting(false)
                  void message.success('Удалено упражнений: ' + result.count)
                } })
              return
            }
            const rows = key === 'selection' ? chosen : key === 'mine' ? list.filter(item => !isBuiltin(item.id))
              : key === 'favorite' ? list.filter(item => item.favorite) : key === 'new' ? list.filter(item => !isBuiltin(item.id) && !exported.includes(item.id)) : list
            void exportRows(rows)
          } }}><Button icon={<MoreOutlined />} aria-label="Действия каталога" /></TrainingMenu>
        </Flex>
      </TrainingToolbar>
      <div className="exercise-catalog-count"><Typography.Text type="secondary">Всего {list.length} · найдено {visible.length}</Typography.Text></div>
      <Tabs activeKey={state.tab} onChange={tab => change({ ...state, tab: tab as State['tab'], sort: tab === 'recent' ? 'last' : state.sort })}
        items={options(tabs).map(({ value, label }) => ({ key: value, label }))} />
      {desktop && <><div className="exercise-categories exercise-sports" aria-label="Виды спорта">
        {options(sportsNav).map(({ value, label }) => <button type="button" key={value} aria-pressed={(state.filters.sport ?? 'all') === value}
          onClick={() => setFilters({ ...state.filters, sport: value, muscles: undefined, category: undefined })}>{label}</button>)}
      </div>
      <ExerciseCategories filters={state.filters} onChange={setFilters} /></>}
      {!!activeFilters.length && <Flex gap={4} align="center" wrap>
        {activeFilters.map(({ field, value, label }) => <Tag closable key={field + value} onClose={event => {
          event.preventDefault()
          setFilters({ ...state.filters, [field]: field === 'muscles' ? state.filters.muscles?.filter(name => name !== value) : undefined })
        }}>{label}</Tag>)}
        <Button size="small" type="link" onClick={() => setFilters(initialFilters)}>Сбросить</Button>
      </Flex>}
      {state.view === 'groups' && <Segmented aria-label="Группировать упражнения" value={state.grouping} options={[
        { label: 'По мышцам', value: 'muscle' }, { label: 'По виду спорта', value: 'sport' },
      ]} onChange={grouping => change({ ...state, grouping: grouping as State['grouping'] })} />}
      {selecting && <div className="exercise-bulk"><Flex gap={5} wrap align="center">
        <Typography.Text strong>Выбрано {selected.length}</Typography.Text>
        <Button size="small" onClick={() => setSelected(visible.map(item => item.id))}>Выбрать найденные</Button>
        <Button size="small" disabled={!selected.length} onClick={() => update(selected, { favorite: true })}>В избранное</Button>
        <Button size="small" disabled={!selected.length} onClick={() => { setCategory(''); setBulk('category') }}>Категория</Button>
        <Button size="small" disabled={!selected.length} onClick={() => { setBulkMuscles([]); setBulk('muscle') }}>Группы мышц</Button>
        <Button size="small" disabled={!selected.length} onClick={() => update(selected, { archived: true }, () => setSelected([]))}>Архивировать</Button>
        <Button size="small" disabled={!selected.length} onClick={() => void exportRows(chosen)}>Экспорт</Button>
        <Button size="small" danger disabled={!selected.length} onClick={() => remove(selected)}>Удалить</Button>
        <Button size="small" type="text" onClick={() => { setSelected([]); setSelecting(false) }}>Готово</Button>
      </Flex></div>}
      <DataState query={catalog} />
      {catalog.data && !visible.length && <Empty text="Упражнения не найдены" />}
      {[...groupRows].map(([group, rows]) => <section key={group} className="exercise-result-group">
        {group && <Typography.Title level={4}>{group}</Typography.Title>}
        <div className={'exercise-card-grid exercise-' + state.view}>{rows.map(item => {
          const index = pinned.findIndex(row => row.id === item.id)
          return <article key={item.id} className="exercise-card" data-traning-drop={index >= 0 ? item.id : undefined} data-traning-scope="exercise-pins">
            <button type="button" className="exercise-card-image" aria-label={'Открыть: ' + item.name} onClick={() => openDetails(item.id)}>
              <ExercisePhoto value={item} compact={state.view === 'list'} />
            </button>
            <div className="exercise-card-top">
              {selecting && <Checkbox aria-label={'Выбрать ' + item.name} checked={selected.includes(item.id)}
                onChange={event => setSelected(event.target.checked ? [...selected, item.id] : selected.filter(id => id !== item.id))} />}
              {index >= 0 && <DragHandle scope="exercise-pins" label={'Перетащить ' + item.name} onDrop={target => move(item.id, target)} />}
              <Button type="text" title={item.favorite ? 'Убрать из избранного' : 'В избранное'}
                aria-label={(item.favorite ? 'Убрать из избранного: ' : 'В избранное: ') + item.name}
                icon={item.favorite ? <StarFilled /> : <StarOutlined />} onClick={() => update([item.id], { favorite: !item.favorite })} />
              <TrainingMenu label={item.name} menu={{ items: [
                { key: 'edit', label: 'Редактировать' }, { key: 'copy', label: 'Копировать' },
                { key: 'pin', label: item.pinRank == null ? 'Закрепить' : 'Открепить', disabled: item.archived },
                ...(index >= 0 ? [
                  { key: 'up', label: 'Поднять закреплённое', disabled: index === 0 },
                  { key: 'down', label: 'Опустить закреплённое', disabled: index === pinned.length - 1 },
                ] : []),
                { key: 'archive', label: item.archived ? 'Восстановить' : 'Архивировать' },
                { key: 'delete', label: 'Удалить', danger: true },
              ], onClick: ({ key }) => {
                if (key === 'edit' || key === 'copy') navigate('/' + root + 'exercise-editor?' + (key === 'edit' ? 'exercise=' : 'copy=') + item.id)
                if (key === 'pin') update([item.id], { pinRank: item.pinRank == null ? pinnedMax + 1 : null })
                if (key === 'up' || key === 'down') {
                  const target = pinned[index + (key === 'up' ? -1 : 1)]
                  if (target) move(item.id, target.id)
                }
                if (key === 'archive') update([item.id], { archived: !item.archived })
                if (key === 'delete') remove([item.id])
              } }}><Button type="text" icon={<MoreOutlined />} aria-label={'Действия: ' + item.name} /></TrainingMenu>
            </div>
            <div className="exercise-card-content">
              <button type="button" className="exercise-card-title" onClick={() => openDetails(item.id)}>
                {index >= 0 && <PushpinFilled aria-hidden="true" title="Закреплено" />}{item.name}
              </button>
              <MuscleTags value={item} />
              <div className="exercise-card-meta"><Sport value={item.sport} /><span>{kinds[item.kind]} · {difficulties[item.difficulty]}</span></div>
              <Typography.Text type="secondary">{item.equipment.join(', ') || 'Без оборудования'}</Typography.Text>
            </div>
          </article>
        })}</div>
      </section>)}
      {visible.length > limit && <Button block onClick={() => setLimit(limit + 30)}>Показать ещё ({visible.length - limit})</Button>}
      <TrainingDrawer open={filtersOpen} title={<Badge count={activeFilters.length} offset={[12, 0]}>Фильтры упражнений</Badge>}
        size="min(520px, 100vw)" mobileSize="84dvh"
        onClose={() => setFiltersOpen(false)} footer={<Button type="primary" block onClick={() => setFiltersOpen(false)}>Показать {visible.length}</Button>}>
        <div className="exercise-library">
          {!desktop && <><div className="training-filter-stack">{display}</div>
            <ExerciseCategories filters={state.filters} onChange={setFilters} /></>}
          <ExerciseFilters rows={list} filters={state.filters} onChange={setFilters} reset={() => setFilters(initialFilters)} />
        </div>
      </TrainingDrawer>
      {bulk && <TrainingDialog open title={bulk === 'muscle' ? 'Изменить основные мышцы' : 'Изменить категорию'}
        okText="Применить" cancelText="Отмена" confirmLoading={batch.isPending} onCancel={() => setBulk(undefined)}
        onOk={() => update(selected, bulk === 'muscle' ? { primary: bulkMuscles } : { category: category.trim() || null }, () => setBulk(undefined))}>
        {bulk === 'muscle' ? <div><VisualMuscles value={bulkMuscles} onChange={setBulkMuscles} /></div> : <Input maxLength={80} value={category}
          aria-label="Новая категория" onChange={event => setCategory(event.target.value)} />}
      </TrainingDialog>}
      <TrainingDialog open={importing} title="Импорт упражнений" onCancel={() => setImporting(false)} cancelText="Закрыть" okText="Импортировать"
        confirmLoading={load.isPending} okButtonProps={{ disabled: !review || !!review.report.errors.length }}
        onOk={() => review && load.mutate({ ...review.source, updateExisting }, { onSuccess: result => {
          void message.success('Добавлено ' + result.count + ' · обновлено ' + result.updates.length); setImporting(false)
        } })}>
        <input hidden ref={input} type="file" accept=".json,application/json" onChange={event => {
          void importFile(event.target.files?.[0]); event.target.value = ''
        }} />
        <Flex vertical gap={8}>
          <Button loading={preview.isPending} onClick={() => input.current?.click()}>Выбрать JSON</Button>
          {(importError || load.error) && <Alert type="error" title={importError || load.error?.message} />}
          {review && <>
            <Typography.Text>Новых {review.report.count} · совпадений {review.report.duplicates.length} · к обновлению {review.report.updates.length}</Typography.Text>
            {review.report.errors.map((value, index) => <Alert key={index} type="warning" title={value} />)}
            {!!review.report.updates.length && <Checkbox checked={updateExisting} onChange={event => setUpdateExisting(event.target.checked)}>Обновить совпадающие записи</Checkbox>}
            <Typography.Text type="secondary">Встроенные в JSON изображения переносятся вместе с упражнениями.</Typography.Text>
          </>}
        </Flex>
      </TrainingDialog>
      <ExerciseDetails value={legacy} close={() => setParams({}, { replace: true })} />
    </div>
  </TrainingLayout>
}

