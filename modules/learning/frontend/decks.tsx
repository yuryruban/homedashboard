import type { CSSProperties } from 'react'
import { useEffect, useRef, useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { App, Button, Card, Checkbox, Divider, Dropdown, Flex, Form, Input, InputNumber, Modal,
  Pagination, Popconfirm, Progress, Select, Switch, Tag, Typography, theme } from 'antd'
import { AppstoreOutlined, BarChartOutlined, CalendarOutlined, ClockCircleOutlined, DeleteOutlined, DownloadOutlined,
  EditOutlined, HolderOutlined, MoreOutlined, PlusOutlined, ReadOutlined, ReloadOutlined, SettingOutlined } from '@ant-design/icons'
import { Link, useNavigate, useSearchParams } from 'react-router-dom'
import { EmptyState, Failure, Loading } from '../../../packages/ui'
import { useRuntime } from '../../../packages/ui/runtime'
import { listLabels, lists, stages } from '../contracts'
import type { CardInput, Deck, DeckDetail, DeckInput, DeckSettings, LearningCard, ListName, Target } from '../contracts'
import { addDays, inList, normalize } from '../learning'
import { browserZone, deckRoute, localDate, path, queryPrefix, todayDayName, useChange, useDeck } from './api'
import { exportCards, importBatches, parseCards, sendBatches } from './card-files'
import { DueTag, StudyActions } from './shared'

import { CoverField } from './cover-field'
import { DeckQuickStart, DeckSummary } from './deck-summary'
import { DeckStatistics } from './statistics'
import { DeckHistory } from './history'
import { LearningOverview } from './overview'

export function DecksPage() {
  const [params] = useSearchParams()
  const id = params.get('deck')
  return id ? <DeckPage key={id} id={id} /> : <Overview dueFirst={params.get('action') === 'study-today'} />
}

function Overview({ dueFirst }: { dueFirst: boolean }) {
  const [editing, setEditing] = useState(false)
  const [zone, setZone] = useState(false)
  const navigate = useNavigate()
  return <>
    <LearningOverview key={String(dueFirst)} dueFirst={dueFirst} create={() => setEditing(true)} configure={() => setZone(true)} />
    {editing && <DeckEditor close={() => setEditing(false)} saved={id => navigate(deckRoute(id))} />}
    {zone && <ZoneEditor close={() => setZone(false)} />}
  </>
}

function ZoneEditor({ close }: { close: () => void }) {
  const runtime = useRuntime()
  const endpoint = 'modules/learning/preferences'
  const result = useQuery({ queryKey: [...queryPrefix, 'preferences'],
    queryFn: () => runtime.request<{ timeZone: string | null }>(endpoint) })
  const save = useChange((timeZone: string | null) => runtime.request(endpoint, 'PUT', { timeZone }), close)
  const clear = useChange(() => runtime.request(path, 'DELETE'))
  const zones = [...new Set([browserZone, 'UTC', ...(result.data?.timeZone ? [result.data.timeZone] : []),
    ...Intl.supportedValuesOf('timeZone')])]
  return <Modal open title="Настройки обучения" footer={null} onCancel={close}>
    <Typography.Paragraph>Часовой пояс обучения</Typography.Paragraph>
    {result.isPending ? <Loading /> : result.error ? <Failure error={result.error} retry={() => void result.refetch()} /> :
      <Select aria-label="Часовой пояс" value={result.data?.timeZone ?? ''} disabled={save.isPending} showSearch
        style={{ width: '100%' }} options={[{ value: '', label: 'Как в браузере · ' + browserZone },
          ...zones.map(zone => ({ value: zone, label: zone }))]} onChange={value => save.mutate(value || null)} />}
    {save.error && <Failure error={save.error} />}
    <Divider />
    <Typography.Paragraph>Удалить все наборы, карточки, историю занятий и статистику. Это действие нельзя отменить.</Typography.Paragraph>
    <Popconfirm title="Очистить весь каталог?" description="Все наборы, карточки и статистика будут удалены без возможности восстановления."
      okText="Очистить" cancelText="Отмена" okButtonProps={{ danger: true }} onConfirm={() => clear.mutateAsync()}>
      <Button danger loading={clear.isPending}>Очистить каталог</Button>
    </Popconfirm>
    {clear.error && <Failure error={clear.error} />}
  </Modal>
}

function DeckEditor({ deck, close, saved }: { deck?: Deck; close: () => void; saved?: (id: string) => void }) {
  const runtime = useRuntime()
  const [form] = Form.useForm<DeckInput>()
  const [coverBusy, setCoverBusy] = useState(false)
  const save = useChange((input: DeckInput) => runtime.request<{ id: string }>(
    deck ? path + '/' + deck.id : path, deck ? 'PUT' : 'POST', input), value => { close(); saved?.(value.id) })
  return <Modal open title={deck ? 'Редактировать набор' : 'Новый набор'} onCancel={close}
    onOk={() => form.submit()} okText="Сохранить" confirmLoading={save.isPending} okButtonProps={{ disabled: coverBusy }}>
    <Form form={form} layout="vertical" initialValues={{ title: deck?.title, description: deck?.description ?? '', image: deck?.image ?? null }}
      onFinish={value => { if (!coverBusy) save.mutate(value) }}>
      <Form.Item name="title" label="Название" rules={[{ required: true, whitespace: true }]}><Input maxLength={120} /></Form.Item>
      <Form.Item name="description" label="Описание"><Input.TextArea rows={3} maxLength={2000} /></Form.Item>
      <Form.Item name="image" label="Обложка"><CoverField onBusy={setCoverBusy} /></Form.Item>
    </Form>
    {save.error && <Failure error={save.error} />}
  </Modal>
}

function SettingsEditor({ deck, close }: { deck: Deck; close: () => void }) {
  const runtime = useRuntime()
  const [form] = Form.useForm<DeckSettings>()
  const save = useChange((input: DeckSettings) => runtime.request(path + '/' + deck.id + '/settings', 'PUT', input), close)
  const clear = useChange(() => runtime.request(path + '/' + deck.id + '/cards', 'DELETE'), close)
  return <Modal open title="Настройки набора" onCancel={close} onOk={() => form.submit()} okText="Сохранить" confirmLoading={save.isPending}
    okButtonProps={{ disabled: clear.isPending }}>
    <Form form={form} layout="vertical" initialValues={deck.settings} onFinish={input =>
      save.mutate({ ...input, flashLimit: input.flashLimit ?? null, memoryLimit: input.memoryLimit ?? null })}>
      <Form.Item name="shuffle" label="Перемешивать карточки" valuePropName="checked"><Switch /></Form.Item>
      <Form.Item name="flashLimit" label="Карточек за сессию в режиме «Карточки»" extra="Пустое поле включает все карточки">
        <InputNumber min={1} max={2147483647} precision={0} placeholder="Все" style={{ width: '100%' }} />
      </Form.Item>
      <Form.Item name="memoryLimit" label="Карточек за сессию в режиме «Запоминание»" extra="Пустое поле включает все карточки">
        <InputNumber min={1} max={2147483647} precision={0} placeholder="Все" style={{ width: '100%' }} />
      </Form.Item>
      <Form.Item name="keyboard" label="Экранная клавиатура"><Select options={[
        { value: 'ru', label: 'Русский' }, { value: 'en', label: 'Английский' }, { value: 'hy', label: 'Армянский' },
      ]} /></Form.Item>
    </Form>
    {save.error && <Failure error={save.error} />}
    <Divider />
    <Typography.Paragraph>Удалить все карточки этого набора, сессии, историю и статистику. Сам набор и его настройки сохранятся.</Typography.Paragraph>
    <Popconfirm title="Очистить все карточки набора?"
      description="Карточки, история и статистика будут удалены без возможности восстановления."
      okText="Очистить" cancelText="Отмена" okButtonProps={{ danger: true }} onConfirm={() => clear.mutateAsync()}>
      <Button danger loading={clear.isPending} disabled={save.isPending}>Очистить все карточки</Button>
    </Popconfirm>
    {clear.error && <Failure error={clear.error} />}
  </Modal>
}

function DeckPage({ id }: { id: string }) {
  const query = useDeck(id)
  if (query.isPending) return <Loading />
  if (query.error) return <Failure error={query.error} retry={() => void query.refetch()} />
  return <DeckContent deck={query.data} />
}

function DeckContent({ deck }: { deck: DeckDetail }) {
  const [params] = useSearchParams()
  const showStatistics = params.get('tab') === 'statistics'
  const showHistory = params.get('tab') === 'history'
  const runtime = useRuntime()
  const navigate = useNavigate()
  const { message } = App.useApp()
  const [editing, setEditing] = useState<'deck' | 'settings' | 'card' | LearningCard | null>(null)
  const [search, setSearch] = useState('')
  const [list, setList] = useState<ListName>('all')
  const [selected, setSelected] = useState<string[]>([])
  const [page, setPage] = useState(1)
  const [drop, setDrop] = useState<string | null>(null)
  const [stage, setStage] = useState<number | undefined>()
  const [order, setOrder] = useState('manual')
  const [pendingImport, setPendingImport] = useState<ReturnType<typeof importBatches> | null>(null)
  const file = useRef<HTMLInputElement>(null)
  const drag = useRef<AbortController | null>(null)
  useEffect(() => () => drag.current?.abort(), [])
  const { token } = theme.useToken()
  const endpoint = path + '/' + deck.id
  const duplicate = useChange(() => runtime.request<{ id: string }>(endpoint + '/duplicate', 'POST'),
    value => navigate(deckRoute(value.id)))
  const remove = useChange(() => runtime.request(endpoint, 'DELETE'), () => navigate('/modules/learning/decks'))
  const dropCard = useChange((id: string) => runtime.request(endpoint + '/cards/' + id, 'DELETE'),
    () => message.success('Карточка удалена'))
  const move = useChange(({ id, targetId }: { id: string; targetId: string }) =>
    runtime.request(endpoint + '/cards/' + id + '/move', 'PUT', { targetId }))
  const abandon = useChange(() => runtime.request(endpoint + '/sessions/' + deck.activeSession, 'DELETE'))
  const upload = useChange((batches: ReturnType<typeof importBatches>) => sendBatches(runtime, endpoint + '/import', batches),
    () => { setPendingImport(null); message.success('Карточки импортированы') })
  const matching = deck.cards.filter(card => (!stage || card.stage === stage) && inList(card, list, deck.today) &&
    (normalize(card.term).includes(normalize(search)) || normalize(card.definition).includes(normalize(search))))
  if (order === 'term') matching.sort((a, b) => a.term.localeCompare(b.term))
  if (order === 'errors') matching.sort((a, b) => b.errors - a.errors)
  if (order === 'due') matching.sort((a, b) => (a.dueDay ?? '9999').localeCompare(b.dueDay ?? '9999'))
  const pageSize = 25
  const currentPage = Math.min(page, Math.max(1, Math.ceil(matching.length / pageSize)))
  const visible = matching.slice((currentPage - 1) * pageSize, currentPage * pageSize)
  const selectedIds = selected.filter(id => deck.cards.some(card => card.id === id))
  const target: Target = selectedIds.length ? { kind: 'selection', ids: selectedIds }
    : stage && list === 'all' && !search.trim() ? { kind: 'stage', stage }
    : stage || search.trim() ? { kind: 'selection', ids: matching.map(card => card.id) }
    : { kind: 'list', list }
  const sortable = list === 'all' && !stage && order === 'manual' && !search.trim()
  const canSort = sortable && !move.isPending
  const dropTarget = (x: number, y: number) => document.elementFromPoint(x, y)?.closest<HTMLElement>('[data-learning-card]')?.dataset.learningCard
  const changeOrder = (id: string, targetId?: string) => {
    if (canSort && targetId && id !== targetId) move.mutate({ id, targetId })
  }
  const errors = [duplicate.error, remove.error, dropCard.error, move.error, abandon.error, upload.error].filter(error => error !== null)

  const palette = {
    '--learning-detail-panel': token.colorBgContainer, '--learning-detail-border': token.colorBorderSecondary,
    '--learning-detail-muted': token.colorTextSecondary, '--learning-detail-fill': token.colorFillQuaternary,
    '--learning-detail-primary': token.colorPrimary,
  } as CSSProperties

  return <section className="page learning-detail" style={palette}>
    <nav aria-label="Навигация по наборам" className="learning-detail-breadcrumb">
      <Link to="/modules/learning/decks">Обучение</Link><span aria-hidden>›</span><span>{deck.title}</span>
    </nav>
    <header className="page-heading learning-detail-heading">
      <div>
        <Flex align="center" gap={8} wrap>
          {deck.image && <img className="learning-custom-cover learning-heading-cover" src={deck.image} alt="" />}
          <Typography.Title level={1}>{deck.title}</Typography.Title>
          <Button type="text" icon={<EditOutlined />} aria-label="Редактировать набор" onClick={() => setEditing('deck')} />
        </Flex>
        {deck.description && <Typography.Text type="secondary" className="learning-text">{deck.description}</Typography.Text>}
      </div>
      <Flex gap={6} wrap>
        <Button icon={<SettingOutlined />} onClick={() => setEditing('settings')}>Настройки</Button>
        <Dropdown trigger={['click']} menu={{ items: (['json', 'csv'] as const).map(format => ({
          key: format, label: format.toUpperCase(), disabled: !deck.cardCount,
          onClick: () => exportCards(deck.cards, deck.title, format),
        })) }}><Button icon={<DownloadOutlined />}>Экспорт</Button></Dropdown>
        <Dropdown trigger={['click']} menu={{ items: [
          { key: 'duplicate', label: 'Дублировать набор', disabled: duplicate.isPending, onClick: () => duplicate.mutate() },
          { key: 'import', label: 'Импорт JSON или CSV', disabled: upload.isPending || !!pendingImport, onClick: () => file.current?.click() },
        ] }}><Button icon={<MoreOutlined />} aria-label="Другие действия с набором" /></Dropdown>
        <Button icon={<PlusOutlined />} type="primary" onClick={() => setEditing('card')}>Карточка</Button>
      </Flex>
    </header>
    <Flex vertical gap={14}>
      <Flex gap={14} wrap className="learning-detail-meta">
        <Tag icon={<AppstoreOutlined />}>Карточек · {deck.cardCount}</Tag>
        <Typography.Text type="secondary"><CalendarOutlined /> Создан {localDate(deck.createdAt, deck.timeZone)}</Typography.Text>
        <Typography.Text type="secondary"><ReloadOutlined /> Изменён {localDate(deck.updatedAt, deck.timeZone)}</Typography.Text>
      </Flex>
      <div className="learning-detail-dashboard">
        <DeckSummary deck={deck} />
        <DeckQuickStart deck={deck} controls={(deck.activeFlash || deck.activeSession) && <Flex gap={8} wrap className="learning-detail-quick-extra">
          {deck.activeFlash && <Button size="small" href={deckRoute(deck.id, 'study') + '&flash=' + deck.activeFlash}>Продолжить просмотр</Button>}
          {deck.activeSession && <Popconfirm title="Прервать сессию?" onConfirm={() => abandon.mutateAsync()}>
            <Button size="small" loading={abandon.isPending}>Прервать сессию</Button>
          </Popconfirm>}
        </Flex>} />
      </div>
      <nav className="learning-detail-nav" aria-label="Разделы набора">
        <Link to={deckRoute(deck.id)} aria-current={!showStatistics && !showHistory ? 'page' : undefined}><ReadOutlined /> Карточки</Link>
        <Link to={deckRoute(deck.id, 'statistics')} aria-current={showStatistics ? 'page' : undefined}><BarChartOutlined /> Статистика</Link>
        <Link to={deckRoute(deck.id, 'history')} aria-current={showHistory ? 'page' : undefined}><ClockCircleOutlined /> История обучения</Link>
      </nav>
      {showStatistics ? <DeckStatistics deck={deck} /> : showHistory ? <DeckHistory deck={deck} /> : <>
      <div className="learning-detail-filters">
        <Input.Search aria-label="Поиск карточек" placeholder="Поиск по термину или определению" allowClear
          value={search} onChange={event => { setSearch(event.target.value); setPage(1) }} />
        <Select aria-label="Статус карточки" value={list} onChange={value => { setList(value); setPage(1); setSelected([]) }}
          options={lists.map(value => ({ value, label: value === 'all' ? 'Статус · Все' : listLabels[value] }))} />
        <Select aria-label="Этап повторения" value={stage ?? 0}
          onChange={value => { setStage(value || undefined); setPage(1) }}
          options={[{ label: 'Этап · Все', value: 0 }, ...stages.map((label, index) => ({ label, value: index + 1 }))]} />
        <Select aria-label="Сортировка карточек" value={order} onChange={value => { setOrder(value); setPage(1) }}
          options={[{ value: 'manual', label: 'Порядок набора' }, { value: 'term', label: 'По термину' },
            { value: 'due', label: 'По дате повторения' }, { value: 'errors', label: 'По числу ошибок' }]} />
      </div>
      <Flex gap={8} wrap align="center" className="learning-detail-selection">
        <Checkbox aria-label="Выбрать карточки на странице" disabled={!visible.length}
          checked={!!visible.length && visible.every(card => selectedIds.includes(card.id))}
          indeterminate={visible.some(card => selectedIds.includes(card.id)) && !visible.every(card => selectedIds.includes(card.id))}
          onChange={event => {
            const visibleIds = visible.map(card => card.id)
            setSelected(event.target.checked ? [...new Set([...selectedIds, ...visibleIds])]
              : selectedIds.filter(id => !visibleIds.includes(id)))
          }} />
        <Typography.Text type="secondary">Выбрано · {selectedIds.length}</Typography.Text>
        <StudyActions deck={deck.id} target={target} disabled={!selectedIds.length && !matching.length} />
        {!!selectedIds.length && <Button type="text" onClick={() => setSelected([])}>Очистить выбор</Button>}
      </Flex>
      {errors.map((error, index) => <Failure key={index} error={error} />)}
      {pendingImport && upload.error && <Button onClick={() => upload.mutate(pendingImport)}>Продолжить импорт</Button>}
      <input hidden type="file" accept=".json,.csv" ref={file} onChange={event => {
        const source = event.target.files?.[0]
        event.target.value = ''
        if (!source) return
        void source.text().then(text => {
          const batches = importBatches(parseCards(text, source.name.toLowerCase().endsWith('.csv') ? 'csv' : 'json'))
          setPendingImport(batches)
          upload.mutate(batches)
        }).catch(error => message.error(error.message))
      }} />
      {upload.isPending && <Loading />}
      {visible.length ? <div className="learning-detail-table-wrap"><table className="learning-detail-table" aria-label="Карточки набора">
        <thead><tr><th scope="col" aria-label="Выбор" /><th scope="col">Термин</th><th scope="col">Определение</th>
          <th scope="col">Этап</th><th scope="col">Статус</th><th scope="col">Последнее изучение</th>
          <th scope="col">Следующее повторение</th><th scope="col">Ошибки</th><th scope="col">Прогресс</th>
          <th scope="col" aria-label="Действия" /></tr></thead>
        <tbody>{visible.map(card => {
        const index = deck.cards.findIndex(row => row.id === card.id)
        return <tr key={card.id} data-learning-card={card.id} data-drop={drop === card.id}
          style={{ outlineColor: token.colorPrimary }}>
            <td className="learning-detail-select-cell"><Flex align="center">
              <Checkbox aria-label={'Выбрать ' + card.term} checked={selectedIds.includes(card.id)}
                onChange={event => setSelected(previous => event.target.checked ? [...previous, card.id] : previous.filter(id => id !== card.id))} />
              {sortable && <Button type="text" className="learning-handle" aria-disabled={!canSort} icon={<HolderOutlined />} aria-label={'Переместить ' + card.term}
                title="Перетащите карточку или нажмите стрелку вверх или вниз"
                onPointerDown={event => {
                  if (!canSort || event.button !== 0) return
                  drag.current?.abort()
                  const controller = new AbortController()
                  drag.current = controller
                  const pointer = event.pointerId
                  const stop = () => { controller.abort(); setDrop(null) }
                  const options = { signal: controller.signal }
                  window.addEventListener('pointermove', next => {
                    if (next.pointerId === pointer) setDrop(dropTarget(next.clientX, next.clientY) ?? null)
                  }, options)
                  window.addEventListener('pointerup', next => {
                    if (next.pointerId !== pointer) return
                    changeOrder(card.id, dropTarget(next.clientX, next.clientY))
                    stop()
                  }, options)
                  window.addEventListener('pointercancel', stop, options)
                  window.addEventListener('blur', stop, options)
                }}
                onKeyDown={event => {
                  if (event.key !== 'ArrowUp' && event.key !== 'ArrowDown') return
                  event.preventDefault()
                  changeOrder(card.id, deck.cards[index + (event.key === 'ArrowUp' ? -1 : 1)]?.id)
                }} />}
            </Flex></td>
            <td className="learning-detail-term"><Link className="learning-text" to={deckRoute(deck.id, 'history') + '&card=' + card.id}>{card.term}</Link></td>
            <td className="learning-detail-definition learning-text">{card.definition}</td>
            <td data-label="Этап"><Tag color={card.stage === 7 ? 'green' : card.stage > 1 ? 'blue' : 'default'}
              title={stages[card.stage - 1]}>Этап {card.stage}</Tag></td>
            <td data-label="Статус">
              <DueTag card={card} today={deck.today} />
              {card.stage === 1 && <Tag>Не изучено</Tag>}
              {card.stage === 7 && <Tag color="green">Изучено</Tag>}
              {card.dueDay === addDays(deck.today, 1) && <Tag color="blue">Завтра</Tag>}
              {card.dueDay && card.dueDay > addDays(deck.today, 1) && <Tag>Запланировано</Tag>}
            </td>
            <td data-label="Последнее">{localDate(card.lastAt, deck.timeZone)}</td>
            <td data-label="Повторение">{card.dueDay ? todayDayName(card.dueDay) : '—'}</td>
            <td data-label="Ошибки">{card.errors}</td>
            <td data-label="Прогресс"><Flex gap={5} align="center">
              <Progress steps={7} size={[9, 8]} percent={card.stage === 1 ? 0 : card.stage / 7 * 100} showInfo={false} aria-label={'Этап ' + card.stage + ' из 7'} />
              <small>{card.stage === 1 ? 0 : card.stage}/7</small>
            </Flex></td>
            <td className="learning-detail-row-actions"><Flex gap={4} wrap>
              <Button type="text" icon={<EditOutlined />} aria-label="Редактировать карточку" onClick={() => setEditing(card)} />
              <Popconfirm title="Удалить карточку?" onConfirm={() => dropCard.mutateAsync(card.id)}>
                <Button danger type="text" aria-label="Удалить карточку" icon={<DeleteOutlined />} />
              </Popconfirm>
            </Flex></td>
        </tr>
      })}</tbody></table></div> : <EmptyState text={deck.cardCount ? 'Карточки не найдены' : 'В наборе пока нет карточек'} />}
      {matching.length > pageSize && <Pagination current={currentPage} total={matching.length} pageSize={pageSize}
        showSizeChanger={false} onChange={setPage} responsive />}
      <Divider style={{ margin: 0 }} />
      <div><Popconfirm title="Удалить набор вместе с карточками и историей?" onConfirm={() => remove.mutateAsync()}>
        <Button danger loading={remove.isPending}>Удалить набор</Button>
      </Popconfirm></div>
      </>}
    </Flex>
    {editing === 'deck' && <DeckEditor deck={deck} close={() => setEditing(null)} />}
    {editing === 'settings' && <SettingsEditor deck={deck} close={() => setEditing(null)} />}
    {(editing === 'card' || typeof editing === 'object' && editing) &&
      <CardEditor endpoint={endpoint} card={editing === 'card' ? undefined : editing} close={() => setEditing(null)} />}
  </section>
}

function CardEditor({ endpoint, card, close }: { endpoint: string; card?: LearningCard; close: () => void }) {
  const runtime = useRuntime()
  const [form] = Form.useForm<CardInput>()
  const save = useChange((input: CardInput) => runtime.request(endpoint + '/cards' + (card ? '/' + card.id : ''),
    card ? 'PUT' : 'POST', input), close)
  return <Modal open onCancel={close} title={card ? 'Редактировать карточку' : 'Новая карточка'}
    okText="Сохранить" onOk={() => form.submit()} confirmLoading={save.isPending}>
    <Form form={form} layout="vertical" initialValues={{ term: card?.term, definition: card?.definition }}
      onFinish={value => save.mutate(value)}>
      <Form.Item name="term" label="Термин" rules={[{ required: true, whitespace: true }]}><Input.TextArea maxLength={1000} autoSize /></Form.Item>
      <Form.Item name="definition" label="Определение" rules={[{ required: true, whitespace: true }]}><Input.TextArea maxLength={4000} rows={4} /></Form.Item>
    </Form>
    {save.error && <Failure error={save.error} />}
  </Modal>
}
