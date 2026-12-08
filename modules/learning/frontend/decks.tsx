import { useEffect, useRef, useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { App, Button, Card, Checkbox, Divider, Dropdown, Flex, Form, Input, InputNumber, Modal,
  Pagination, Popconfirm, Select, Switch, Tag, Typography, theme } from 'antd'
import { DeleteOutlined, EditOutlined, HolderOutlined, PlusOutlined } from '@ant-design/icons'
import { Link, useNavigate, useSearchParams } from 'react-router-dom'
import { EmptyState, Failure, Loading, Page } from '../../../packages/ui'
import { useRuntime } from '../../../packages/ui/runtime'
import { listLabels, lists } from '../contracts'
import type { CardInput, Deck, DeckDetail, DeckInput, DeckSettings, LearningCard, ListName, Target } from '../contracts'
import { inList, normalize } from '../learning'
import { browserZone, deckRoute, localDate, path, queryPrefix, sessionRoute, studyRoute, useChange, useDeck, useDecks } from './api'
import { exportCards, importBatches, parseCards, sendBatches } from './card-files'
import { DueTag, Metrics, StudyActions } from './shared'

export function DecksPage() {
  const [params] = useSearchParams()
  const id = params.get('deck')
  return id ? <DeckPage key={id} id={id} /> : <Overview dueFirst={params.get('action') === 'study-today'} />
}

function Overview({ dueFirst }: { dueFirst: boolean }) {
  const decks = useDecks()
  const [editing, setEditing] = useState(false)
  const [zone, setZone] = useState(false)
  const navigate = useNavigate()
  const list = decks.data ?? []
  const count = (key: 'cardCount' | 'dueCount' | 'learnedCount') => list.reduce((total, deck) => total + deck[key], 0)
  const display = dueFirst ? [...list].sort((a, b) => b.dueCount - a.dueCount) : list
  return <Page title="Обучение" actions={<Flex wrap gap={8}>
    <Button onClick={() => setZone(true)}>Часовой пояс</Button>
    <Button type="primary" icon={<PlusOutlined />} onClick={() => setEditing(true)}>Новый набор</Button>
  </Flex>}>
    {decks.isPending ? <Loading /> : decks.error ? <Failure error={decks.error} retry={() => void decks.refetch()} /> :
      <Flex vertical gap={16}>
        <Metrics items={[{ label: 'К повторению сегодня', value: count('dueCount') }, { label: 'Наборы', value: list.length },
          { label: 'Карточки', value: count('cardCount') }, { label: 'Изучено', value: count('learnedCount') }]} />
        {display.length ? <div className="learning-decks">{display.map(deck => <Card key={deck.id}
          title={<Link to={deckRoute(deck.id)}>{deck.title}</Link>}>
          <Flex vertical gap={12}>
            {deck.description && <Typography.Text className="learning-text">{deck.description}</Typography.Text>}
            <Flex gap={8} wrap><Tag>Карточки · {deck.cardCount}</Tag><Tag>Изучено · {deck.learnedCount}</Tag>
              {deck.dueCount > 0 && <Tag color="gold">К повторению · {deck.dueCount}</Tag>}</Flex>
            <StudyActions deck={deck.id} target={{ kind: 'list', list: 'all' }}
              disabled={!deck.cardCount} activeSession={deck.activeSession} />
            <Flex gap={8} wrap>
              {deck.dueCount > 0 && <Button href={deck.activeSession ? deckRoute(deck.id)
                : studyRoute(deck.id, 'memory', { kind: 'list', list: 'due' })}>Учить сегодня</Button>}
              <Button href={deckRoute(deck.id, 'statistics')}>Статистика</Button>
            </Flex>
          </Flex>
        </Card>)}</div> : <EmptyState text="Пока нет наборов" action={<Button onClick={() => setEditing(true)}>Создать набор</Button>} />}
      </Flex>}
    {editing && <DeckEditor close={() => setEditing(false)} saved={id => navigate(deckRoute(id))} />}
    {zone && <ZoneEditor close={() => setZone(false)} />}
  </Page>
}

function ZoneEditor({ close }: { close: () => void }) {
  const runtime = useRuntime()
  const endpoint = 'modules/learning/preferences'
  const result = useQuery({ queryKey: [...queryPrefix, 'preferences'],
    queryFn: () => runtime.request<{ timeZone: string | null }>(endpoint) })
  const save = useChange((timeZone: string | null) => runtime.request(endpoint, 'PUT', { timeZone }), close)
  const zones = [...new Set([browserZone, 'UTC', ...(result.data?.timeZone ? [result.data.timeZone] : []),
    ...Intl.supportedValuesOf('timeZone')])]
  return <Modal open title="Часовой пояс обучения" footer={null} onCancel={close}>
    {result.isPending ? <Loading /> : result.error ? <Failure error={result.error} retry={() => void result.refetch()} /> :
      <Select aria-label="Часовой пояс" value={result.data?.timeZone ?? ''} disabled={save.isPending} showSearch
        style={{ width: '100%' }} options={[{ value: '', label: 'Как в браузере · ' + browserZone },
          ...zones.map(zone => ({ value: zone, label: zone }))]} onChange={value => save.mutate(value || null)} />}
    {save.error && <Failure error={save.error} />}
  </Modal>
}

function DeckEditor({ deck, close, saved }: { deck?: Deck; close: () => void; saved?: (id: string) => void }) {
  const runtime = useRuntime()
  const [form] = Form.useForm<DeckInput>()
  const save = useChange((input: DeckInput) => runtime.request<{ id: string }>(
    deck ? path + '/' + deck.id : path, deck ? 'PUT' : 'POST', input), value => { close(); saved?.(value.id) })
  return <Modal open title={deck ? 'Редактировать набор' : 'Новый набор'} onCancel={close}
    onOk={() => form.submit()} okText="Сохранить" confirmLoading={save.isPending}>
    <Form form={form} layout="vertical" initialValues={{ title: deck?.title, description: deck?.description ?? '' }}
      onFinish={value => save.mutate(value)}>
      <Form.Item name="title" label="Название" rules={[{ required: true, whitespace: true }]}><Input maxLength={120} /></Form.Item>
      <Form.Item name="description" label="Описание"><Input.TextArea rows={3} maxLength={2000} /></Form.Item>
    </Form>
    {save.error && <Failure error={save.error} />}
  </Modal>
}

function SettingsEditor({ deck, close }: { deck: Deck; close: () => void }) {
  const runtime = useRuntime()
  const [form] = Form.useForm<DeckSettings>()
  const save = useChange((input: DeckSettings) => runtime.request(path + '/' + deck.id + '/settings', 'PUT', input), close)
  return <Modal open title="Настройки набора" onCancel={close} onOk={() => form.submit()} okText="Сохранить" confirmLoading={save.isPending}>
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
  </Modal>
}

function DeckPage({ id }: { id: string }) {
  const query = useDeck(id)
  if (query.isPending) return <Loading />
  if (query.error) return <Failure error={query.error} retry={() => void query.refetch()} />
  return <DeckContent deck={query.data} />
}

function DeckContent({ deck }: { deck: DeckDetail }) {
  const runtime = useRuntime()
  const navigate = useNavigate()
  const { message } = App.useApp()
  const [editing, setEditing] = useState<'deck' | 'settings' | 'card' | LearningCard | null>(null)
  const [search, setSearch] = useState('')
  const [list, setList] = useState<ListName>('all')
  const [selected, setSelected] = useState<string[]>([])
  const [page, setPage] = useState(1)
  const [drop, setDrop] = useState<string | null>(null)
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
  const matching = deck.cards.filter(card => inList(card, list, deck.today) &&
    (normalize(card.term).includes(normalize(search)) || normalize(card.definition).includes(normalize(search))))
  const pageSize = 25
  const currentPage = Math.min(page, Math.max(1, Math.ceil(matching.length / pageSize)))
  const visible = matching.slice((currentPage - 1) * pageSize, currentPage * pageSize)
  const selectedIds = selected.filter(id => deck.cards.some(card => card.id === id))
  const target: Target = selectedIds.length ? { kind: 'selection', ids: selectedIds } : { kind: 'list', list }
  const sortable = list === 'all' && !search.trim()
  const canSort = sortable && !move.isPending
  const dropTarget = (x: number, y: number) => document.elementFromPoint(x, y)?.closest<HTMLElement>('[data-learning-card]')?.dataset.learningCard
  const changeOrder = (id: string, targetId?: string) => {
    if (canSort && targetId && id !== targetId) move.mutate({ id, targetId })
  }
  const errors = [duplicate.error, remove.error, dropCard.error, move.error, abandon.error, upload.error].filter(error => error !== null)

  return <Page title={deck.title} description={deck.description} actions={<Flex gap={8} wrap>
    <Button icon={<PlusOutlined />} type="primary" onClick={() => setEditing('card')}>Карточка</Button>
    <Dropdown trigger={['click']} menu={{ items: [
      { key: 'edit', label: 'Редактировать набор', onClick: () => setEditing('deck') },
      { key: 'settings', label: 'Настройки набора', onClick: () => setEditing('settings') },
      { key: 'duplicate', label: 'Дублировать', disabled: duplicate.isPending, onClick: () => duplicate.mutate() },
      { key: 'import', label: 'Импорт JSON или CSV', disabled: upload.isPending || !!pendingImport, onClick: () => file.current?.click() },
      ...(['json', 'csv'] as const).map(format => ({ key: format, label: 'Экспорт ' + format.toUpperCase(),
        disabled: !deck.cardCount, onClick: () => exportCards(deck.cards, deck.title, format) })),
    ] }}><Button>Действия</Button></Dropdown>
  </Flex>}>
    <Flex vertical gap={16}>
      <Flex gap={12} wrap><Link to="/modules/learning/decks">Все наборы</Link>
        <Link to={deckRoute(deck.id, 'statistics')}>Статистика и канбан</Link>
        <Typography.Text type="secondary">Создан {localDate(deck.createdAt, deck.timeZone)}</Typography.Text>
        <Typography.Text type="secondary">Изменён {localDate(deck.updatedAt, deck.timeZone)}</Typography.Text></Flex>
      <Card size="small">
        <Flex vertical gap={12}>
          {deck.activeFlash && <div><Button href={deckRoute(deck.id, 'study') + '&flash=' + deck.activeFlash}>Продолжить просмотр</Button></div>}
          {deck.activeSession && <Flex gap={8} wrap>
            <Button type="primary" href={sessionRoute(deck.id, deck.activeSession)}>Продолжить запоминание</Button>
            <Popconfirm title="Прервать сессию?" onConfirm={() => abandon.mutateAsync()}>
              <Button loading={abandon.isPending}>Прервать</Button>
            </Popconfirm>
          </Flex>}
          <Flex gap={8} wrap align="center">
            <Select aria-label="Список карточек" value={list} onChange={value => { setList(value); setPage(1); setSelected([]) }}
              style={{ minWidth: 210 }} options={lists.map(value => ({
                value, label: listLabels[value] + ' · ' + deck.cards.filter(card => inList(card, value, deck.today)).length,
              }))} />
            <StudyActions deck={deck.id} target={target} disabled={!selectedIds.length && !deck.cards.some(card => inList(card, list, deck.today))} />
            {deck.dueCount > 0 && !deck.activeSession && <Button href={studyRoute(deck.id, 'memory', { kind: 'list', list: 'due' })}>
              Учить сегодня · {deck.dueCount}
            </Button>}
            {!!selectedIds.length && <Button type="text" onClick={() => setSelected([])}>Снять выбор · {selectedIds.length}</Button>}
          </Flex>
        </Flex>
      </Card>
      <Input.Search aria-label="Поиск карточек" placeholder="Поиск по термину и определению" allowClear
        value={search} onChange={event => { setSearch(event.target.value); setPage(1) }} />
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
      {visible.length ? <div className="learning-card-list">{visible.map(card => {
        const index = deck.cards.findIndex(row => row.id === card.id)
        return <Card key={card.id} size="small">
          <div className="learning-card-row" data-learning-card={card.id} data-drop={drop === card.id}
            style={{ outlineColor: token.colorPrimary }}>
            <Flex align="center">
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
            </Flex>
            <Flex vertical gap={4}>
              <Typography.Text strong className="learning-text">{card.term}</Typography.Text>
              <Typography.Text className="learning-text">{card.definition}</Typography.Text>
              <div><DueTag card={card} today={deck.today} /></div>
            </Flex>
            <Flex gap={4} wrap className="learning-card-actions">
              <Button type="text" icon={<EditOutlined />} aria-label="Редактировать карточку" onClick={() => setEditing(card)} />
              <Button type="text" href={deckRoute(deck.id, 'history') + '&card=' + card.id}>История</Button>
              <Popconfirm title="Удалить карточку?" onConfirm={() => dropCard.mutateAsync(card.id)}>
                <Button danger type="text" aria-label="Удалить карточку" icon={<DeleteOutlined />} />
              </Popconfirm>
            </Flex>
          </div>
        </Card>
      })}</div> : <EmptyState text={deck.cardCount ? 'Карточки не найдены' : 'В наборе пока нет карточек'} />}
      {matching.length > pageSize && <Pagination current={currentPage} total={matching.length} pageSize={pageSize}
        showSizeChanger={false} onChange={setPage} responsive />}
      <Divider style={{ margin: 0 }} />
      <div><Popconfirm title="Удалить набор вместе с карточками и историей?" onConfirm={() => remove.mutateAsync()}>
        <Button danger loading={remove.isPending}>Удалить набор</Button>
      </Popconfirm></div>
    </Flex>
    {editing === 'deck' && <DeckEditor deck={deck} close={() => setEditing(null)} />}
    {editing === 'settings' && <SettingsEditor deck={deck} close={() => setEditing(null)} />}
    {(editing === 'card' || typeof editing === 'object' && editing) &&
      <CardEditor endpoint={endpoint} card={editing === 'card' ? undefined : editing} close={() => setEditing(null)} />}
  </Page>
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
