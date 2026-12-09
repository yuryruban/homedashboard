import { useState } from 'react'
import type { CSSProperties, ReactNode } from 'react'
import { AimOutlined, AppstoreOutlined, BarChartOutlined, BookOutlined, CalendarOutlined, CheckCircleFilled,
  InfoCircleOutlined, PlayCircleOutlined, RightOutlined, UnorderedListOutlined, WarningOutlined } from '@ant-design/icons'
import { Button, Card, Dropdown, Flex, Progress, Tag, Tooltip, Typography, theme } from 'antd'
import { Link, Navigate, useSearchParams } from 'react-router-dom'
import { Failure, Loading } from '../../../packages/ui'
import { stages } from '../contracts'
import type { DeckDetail, LearningCard, ListName, Statistics } from '../contracts'
import { addDays } from '../learning'
import { deckRoute, studyRoute, todayDayName, useDeckStatistics } from './api'
import { useQuickStudy } from './shared'

export function StatisticsPage() {
  const [params] = useSearchParams()
  const id = params.get('deck')
  return <Navigate replace to={id ? deckRoute(id, 'statistics') : '/modules/learning/decks'} />
}

function Panel({ title, subtitle, icon, children }: { title: string; subtitle: string; icon: ReactNode; children: ReactNode }) {
  return <Card size="small" className="learning-stat-panel">
    <header className="learning-stat-title"><span aria-hidden>{icon}</span><div>
      <Typography.Title level={3}>{title}</Typography.Title>
      <Typography.Text type="secondary">{subtitle}</Typography.Text>
    </div></header>
    {children}
  </Card>
}

export function DeckStatistics({ deck }: { deck: DeckDetail }) {
  const stats = useDeckStatistics(deck.id)
  const { token } = theme.useToken()
  if (stats.error) return <Failure error={stats.error} retry={() => void stats.refetch()} />
  if (!stats.data) return <Loading />
  const palette = {
    '--stat-panel': token.colorBgContainer, '--stat-border': token.colorBorderSecondary,
    '--stat-muted': token.colorTextSecondary, '--stat-blue': token.colorPrimary,
    '--stat-green': token.colorSuccess, '--stat-red': token.colorError, '--stat-fill': token.colorFillQuaternary,
  } as CSSProperties
  const data = stats.data
  return <div className="learning-stat" style={palette}>
    <ReviewBoard deck={deck} />
    <div className="learning-stat-panels">
      <Focus deck={deck} />
      <Difficult deck={deck} data={data.difficult} />
      <Activity deck={deck} data={data.activity} />
      <Forecast deck={deck} data={data.forecast} />
    </div>
    <Totals deck={deck} stats={data} />
  </div>
}

function ReviewBoard({ deck }: { deck: DeckDetail }) {
  const [expanded, setExpanded] = useState<number[]>([])
  const [list, setList] = useState(false)
  const indices = stages.map((_, index) => index)
  const allExpanded = expanded.length === stages.length
  return <Card size="small" className="learning-stat-board-panel">
    <header className="learning-stat-board-heading">
      <Typography.Title level={2}>Интервальное повторение — доска прогресса <Tooltip title="Карточки переходят между этапами по результатам запоминания."><InfoCircleOutlined aria-label="Как работают этапы" /></Tooltip></Typography.Title>
      <Flex gap={6} wrap>
        <Button aria-label="Доска" aria-pressed={!list} type={!list ? 'primary' : 'default'} icon={<AppstoreOutlined />} onClick={() => setList(false)} />
        <Button aria-label="Список" aria-pressed={list} type={list ? 'primary' : 'default'} icon={<UnorderedListOutlined />} onClick={() => setList(true)} />
        <Button aria-expanded={allExpanded} onClick={() => setExpanded(allExpanded ? [] : indices)}>{allExpanded ? 'Свернуть' : 'Подробнее'}</Button>
      </Flex>
    </header>
    <div className="learning-stat-board" data-list={list} tabIndex={list ? undefined : 0} aria-label="Семь этапов интервального повторения">
      {stages.map((stage, index) => {
        const cards = deck.cards.filter(card => card.stage === index + 1)
        const open = expanded.includes(index)
        return <section key={stage} className="learning-stat-column" data-stage={index + 1}>
          <h3>{stage}{cards.length ? <Dropdown trigger={['click']} menu={{ items: [
            { key: 'memory', label: <Link to={studyRoute(deck.id, 'memory', { kind: 'stage', stage: index + 1 })}>Запоминание</Link> },
            { key: 'flash', label: <Link to={studyRoute(deck.id, 'flash', { kind: 'stage', stage: index + 1 })}>Карточки</Link> },
          ] }}><Button size="small" type="text" aria-label={stage + ' · ' + cards.length + ' · режимы обучения'}>{cards.length}</Button></Dropdown>
            : <span>0</span>}</h3>
          <div className="learning-stat-column-cards">
            {(open ? cards : cards.slice(0, 3)).map(card => <BoardCard key={card.id} deck={deck} card={card} />)}
            {cards.length === 0 && <span className="learning-stat-empty">Нет карточек</span>}
          </div>
          {cards.length > 3 && <Button type="text" block size="small" aria-expanded={open}
            onClick={() => setExpanded(previous => open ? previous.filter(value => value !== index) : [...previous, index])}>
            {open ? 'Свернуть' : '+ ещё ' + (cards.length - 3)}
          </Button>}
        </section>
      })}
    </div>
  </Card>
}

function BoardCard({ deck, card }: { deck: DeckDetail; card: LearningCard }) {
  const date = card.dueDay
  return <Link className="learning-stat-note" to={deckRoute(deck.id, 'history') + '&card=' + card.id}>
    <div><strong>{card.term}</strong>{card.stage === 7 && <CheckCircleFilled className="learning-stat-success" aria-label="Изучено" />}</div>
    <span>{card.definition}</span>
    {date && <small data-overdue={date < deck.today}><CalendarOutlined /> {date === deck.today ? 'Сегодня' : todayDayName(date)}
      {date < deck.today && ' · Просрочено'}</small>}
  </Link>
}

function Focus({ deck }: { deck: DeckDetail }) {
  const start = useQuickStudy(deck.id)
  const groups: { id: ListName; label: string; count: number; icon: ReactNode }[] = [
    { id: 'overdue', label: 'Просроченные повторения', count: deck.overdueCount, icon: <WarningOutlined /> },
    { id: 'today', label: 'Повторение сегодня', count: deck.todayCount, icon: <CalendarOutlined /> },
    { id: 'new', label: 'Неизученные', count: deck.stageCounts[0], icon: <BookOutlined /> },
  ]
  const total = groups.reduce((sum, group) => sum + group.count, 0)
  return <Panel title="Сегодняшний фокус" subtitle="Рекомендуется изучить в первую очередь" icon={<AimOutlined />}>
    <div className="learning-stat-rows">
      {groups.map(group => <Button key={group.id} block className="learning-stat-focus-row" data-kind={group.id}
        {...start(group.id, group.count)}><span>{group.icon} {group.label}</span><strong>{group.count}</strong><RightOutlined /></Button>)}
    </div>
    <Button block type="primary" icon={<PlayCircleOutlined />} {...start('focus', total)}>Начать изучение · {total}</Button>
  </Panel>
}

function Difficult({ deck, data }: { deck: DeckDetail; data: Statistics['difficult'] }) {
  const [expanded, setExpanded] = useState(false)
  return <Panel title="Проблемные карточки" subtitle="Чаще всего допускались ошибки" icon={<WarningOutlined className="learning-stat-warning" />}>
    {data.length ? <div className="learning-stat-rows">
      {(expanded ? data : data.slice(0, 3)).map(card => <Link className="learning-stat-difficult-row" key={card.id}
        to={deckRoute(deck.id, 'history') + '&card=' + card.id}>
        <span><strong>{card.term}</strong><small>{deck.cards.find(item => item.id === card.id)?.definition}</small></span>
        <Tag color="red">{card.errors}</Tag><RightOutlined />
      </Link>)}
    </div> : <p className="learning-stat-empty">Пока нет ошибок</p>}
    {data.length > 3 && <Button block type="link" size="small" aria-expanded={expanded} onClick={() => setExpanded(!expanded)}>
      {expanded ? 'Свернуть' : 'Показать все (' + data.length + ')'}
    </Button>}
  </Panel>
}

function Activity({ deck, data }: { deck: DeckDetail; data: Statistics['activity'] }) {
  const counts = new Map(data.map(entry => [entry.day, entry.reviewed]))
  const days = Array.from({ length: 7 }, (_, index) => {
    const day = addDays(deck.today, index - 6)
    return { day, count: counts.get(day) ?? 0 }
  })
  const step = Math.max(1, Math.ceil(Math.max(...days.map(day => day.count)) / 4))
  const max = step * 4
  return <Panel title="Динамика обучения" subtitle="Пройдено карточек за последние 7 дней" icon={<BarChartOutlined />}>
    <div className="learning-stat-chart">
      <div className="learning-stat-chart-axis" aria-hidden>{[4, 3, 2, 1, 0].map(n => <span key={n}>{step * n}</span>)}</div>
      <div className="learning-stat-chart-bars">
        {days.map(({ day, count }) => {
          const label = day === deck.today ? 'Сегодня' : todayDayName(day)
          return <div key={day} className="learning-stat-chart-day" aria-label={label + ' · ' + count}>
            <div className="learning-stat-chart-track" title={label + ' · ' + count}>
              <span data-today={day === deck.today} style={{ height: count / max * 100 + '%' }}>{count > 0 && <small>{count}</small>}</span>
            </div>
            <small>{label}</small>
          </div>
        })}
      </div>
    </div>
  </Panel>
}

function Forecast({ deck, data }: { deck: DeckDetail; data: Statistics['forecast'] }) {
  const [expanded, setExpanded] = useState(false)
  const days = data.filter(row => row.count > 0)
  const max = Math.max(1, ...days.map(row => row.count))
  return <Panel title="Прогноз повторений" subtitle="Ожидаемая нагрузка на 30 дней" icon={<CalendarOutlined />}>
    {days.length ? <div className="learning-stat-rows">
      {(expanded ? days : days.slice(0, 5)).map(row => <div className="learning-stat-forecast-row" key={row.day}>
        <span>{row.day === addDays(deck.today, 1) ? 'Завтра, ' : ''}{todayDayName(row.day)}</span>
        <Progress size="small" percent={row.count / max * 100} showInfo={false} aria-label={todayDayName(row.day) + ' · ' + row.count} />
        <strong>{row.count}</strong>
      </div>)}
    </div> : <p className="learning-stat-empty">Повторений на ближайшие 30 дней нет</p>}
    {days.length > 5 && <Button block type="link" size="small" aria-expanded={expanded} onClick={() => setExpanded(!expanded)}>
      {expanded ? 'Свернуть' : 'Все даты'}
    </Button>}
  </Panel>
}

function Totals({ deck, stats }: { deck: DeckDetail; stats: Statistics }) {
  const delta = (value: number | null, suffix = '') => value ? <span className={value > 0 ? 'learning-stat-success' : 'learning-stat-negative'}>
    {value > 0 ? '+' : '−'}{Math.abs(value)} п. п.{suffix}</span> : null
  const values = [
    { title: 'Прогресс изучения', value: (deck.cardCount ? Math.round(100 * deck.learnedCount / deck.cardCount) : 0) + '%', detail: delta(stats.progressChange, ' за 7 дней') },
    { title: 'Точность с первой попытки', value: deck.firstAccuracy === null ? '—' : deck.firstAccuracy + '%', detail: delta(stats.accuracyChange, ' за 7 дней') },
    { title: 'Сессии всего', value: stats.completedSessions, detail: stats.recentSessions + ' за 7 дней' },
    { title: 'Ответов', value: stats.correct + stats.incorrect, detail: stats.correct + ' верных · ' + stats.incorrect + ' ошибок' },
    { title: 'Дней подряд', value: stats.streak, detail: 'Лучшая серия · ' + stats.bestStreak },
    { title: 'Повторений', value: stats.forecast.reduce((count, row) => count + row.count, 0), detail: 'В ближайшие 30 дней' },
  ]
  return <Card size="small" className="learning-stat-totals" title={<><BarChartOutlined /> Статистика набора</>}>
    <dl>{values.map(({ title, value, detail }) => <div key={title}>
      <dd>{value}</dd><dt>{title}</dt>{detail && <small>{detail}</small>}
    </div>)}</dl>
  </Card>
}
