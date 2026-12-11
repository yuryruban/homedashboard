import { useState } from 'react'
import type { CSSProperties } from 'react'
import { BarChartOutlined, BookOutlined, CalendarOutlined, CheckCircleOutlined, ClockCircleOutlined,
  BlockOutlined, PlayCircleOutlined, PlusOutlined, ReadOutlined, ReloadOutlined, AimOutlined, WarningOutlined } from '@ant-design/icons'
import { Button, Card, Flex, Modal, Typography, theme } from 'antd'
import { Link } from 'react-router-dom'
import { EmptyState, Failure, Loading } from '../../../packages/ui'
import type { Deck } from '../contracts'
import { stages } from '../contracts'
import { deckRoute, sessionRoute, studyRoute, useDecks } from './api'

import armenianCover from './covers/armenian.jpg'
import englishCover from './covers/english.jpg'
import { useQuickStudy } from './shared'
const all = { kind: 'list', list: 'all' } as const
const stageLabels = ['Новые', '1 день', '3 дня', '7 дней', '14 дней', '30 дней', 'Изучено']
const filters = [
  { id: 'all', label: 'Мои наборы' }, { id: 'today', label: 'Сегодня', key: 'todayCount' },
  { id: 'overdue', label: 'Просроченные', key: 'overdueCount' },
  { id: 'tomorrow', label: 'Завтра', key: 'tomorrowCount' },
  { id: 'learned', label: 'Изученные', key: 'learnedCount' },
] as const
type Filter = typeof filters[number]['id'] | 'due'

export function LearningOverview({ dueFirst, create, configure }: {
  dueFirst: boolean; create: () => void; configure: () => void
}) {
  const decks = useDecks()
  const [filter, setFilter] = useState<Filter>(dueFirst ? 'due' : 'all')
  const [statistics, setStatistics] = useState(false)
  const { token } = theme.useToken()
  const items = decks.data ?? []
  const count = (key: 'cardCount' | 'learnedCount' | 'todayCount' | 'overdueCount' | 'tomorrowCount') =>
    items.reduce((total, deck) => total + deck[key], 0)
  const total = count('cardCount')
  const learned = count('learnedCount')
  const percent = total ? Math.round(100 * learned / total) : 0
  const current = filters.find(item => item.id === filter)
  const visible = filter === 'due' ? items.filter(deck => deck.dueCount).sort((a, b) => b.dueCount - a.dueCount)
    : current && 'key' in current ? items.filter(deck => deck[current.key] > 0) : items
  const metrics = [
    { label: 'Наборов', value: items.length, icon: <BlockOutlined />, tone: 'neutral' },
    { label: 'Всего карточек', value: total, icon: <ReadOutlined />, tone: 'neutral' },
    { label: 'Изучено', value: learned, detail: percent + '%', icon: <CheckCircleOutlined />, tone: 'green' },
    { label: 'К повторению сегодня', value: count('todayCount'), icon: <ReloadOutlined />, tone: 'blue' },
    { label: 'Просрочено', value: count('overdueCount'), icon: <WarningOutlined />, tone: 'orange' },
    { label: 'Повторение завтра', value: count('tomorrowCount'), icon: <CalendarOutlined />, tone: 'blue' },
  ]
  const palette = {
    '--learn-panel': token.colorBgContainer, '--learn-border': token.colorBorderSecondary,
    '--learn-muted': token.colorTextSecondary, '--learn-faint': token.colorFillSecondary,
    '--learn-primary': token.colorPrimary, '--learn-green': token.colorSuccess,
    '--learn-orange': token.colorWarning, '--learn-blue': token.colorPrimary, '--learn-violet': 'color-mix(in srgb, ' + token.purple + ' 66%, ' + token.colorText + ')',
  } as CSSProperties

  return <section className="page learning-overview" style={palette}>
    <header className="page-heading">
      <div className="learning-overview-title">
        <ReadOutlined aria-hidden />
        <div><Typography.Title level={1}>Обучение</Typography.Title>
          <Typography.Text type="secondary">Изучение терминов и интервальные повторения</Typography.Text></div>
      </div>
      <Flex gap={8} wrap>
        <Button icon={<ClockCircleOutlined />} aria-label="Настройки обучения" title="Настройки обучения" onClick={configure} />
        <Button icon={<BarChartOutlined />} onClick={() => setStatistics(true)} disabled={!items.length}>Статистика по всем наборам</Button>
        <Button type="primary" icon={<PlusOutlined />} onClick={create}>Новый набор</Button>
      </Flex>
    </header>
    {decks.isPending ? <Loading /> : decks.error ? <Failure error={decks.error} retry={() => void decks.refetch()} /> :
      <div className="learning-overview-body">
        <div className="learning-overview-metrics">
          {metrics.map(({ label, value, detail, icon, tone }) => <div key={label} className="learning-overview-metric" data-tone={tone}>
            <span className="learning-overview-icon" aria-hidden>{icon}</span>
            <div><div className="learning-overview-caption">{label}</div>
              <strong>{value}</strong>{detail && <span className="learning-overview-detail">{detail}</span>}</div>
          </div>)}
        </div>
        {items.length > 0 && <Flex className="learning-overview-filters" gap={8} wrap role="group" aria-label="Фильтр наборов">
          {filter === 'due' && <Button type="primary" aria-pressed>К повторению · {count('todayCount') + count('overdueCount')}</Button>}
          {filters.map(option => <Button key={option.id} type={option.id === filter ? 'primary' : 'default'}
            aria-pressed={option.id === filter} onClick={() => setFilter(option.id)}>
            {option.label}<span className="learning-overview-badge">{'key' in option ? count(option.key) : items.length}</span>
          </Button>)}
        </Flex>}
        {visible.length ? <div className="learning-overview-decks">{visible.map(deck => <DeckRow key={deck.id} deck={deck} />)}</div> :
          <EmptyState text={items.length ? 'В этой категории нет наборов' : 'Пока нет наборов'}
            action={<Button onClick={items.length ? () => setFilter('all') : create}>{items.length ? 'Мои наборы' : 'Создать набор'}</Button>} />}
      </div>}
    <Modal open={statistics} title="Статистика по всем наборам" onCancel={() => setStatistics(false)} footer={null}>
      <Flex vertical gap={12}>
        <Typography.Text>Изучено {learned} из {total} карточек ({percent}%)</Typography.Text>
        {items.map(deck => <Flex key={deck.id} justify="space-between" gap={12} wrap>
          <Link to={deckRoute(deck.id, 'statistics')}>{deck.title}</Link>
          <Typography.Text type="secondary">{deck.learnedCount} из {deck.cardCount} изучено</Typography.Text>
        </Flex>)}
      </Flex>
    </Modal>
  </section>
}

function DeckRow({ deck }: { deck: Deck }) {
  const start = useQuickStudy(deck.id)
  const name = deck.title.trim().toLowerCase()
  const cover = deck.image ?? (/^(армянский|հայերեն|armenian)(\s|$)/u.test(name) ? armenianCover
    : /^(английский|english)(\s|$)/u.test(name) ? englishCover : undefined)
  const figures = [
    { label: 'Всего', value: deck.cardCount },
    { label: 'Неизучено', value: deck.stageCounts[0] },
    { label: 'Сегодня', value: deck.todayCount, tone: 'blue' },
    { label: 'Просрочено', value: deck.overdueCount, tone: 'orange' },
    { label: 'Завтра', value: deck.tomorrowCount, tone: 'violet' },
    { label: 'Изучено', value: deck.learnedCount, tone: 'green' },
  ]
  const actions = [
    { list: 'new', label: 'Учить неизученные', count: deck.stageCounts[0], tone: 'green', icon: <BlockOutlined /> },
    { list: 'today', label: 'Повторить сегодня', count: deck.todayCount, tone: 'blue', icon: <ReloadOutlined /> },
    { list: 'overdue', label: 'Просроченные', count: deck.overdueCount, tone: 'orange', icon: <WarningOutlined /> },
    { list: 'tomorrow', label: 'Повторить завтра', count: deck.tomorrowCount, tone: 'violet', icon: <CalendarOutlined /> },
  ] as const

  return <Card className="learning-overview-row">
    <div className="learning-overview-deck-layout">
      <Link className="learning-overview-cover" data-custom={!!deck.image} to={deckRoute(deck.id)} aria-label={'Открыть набор «' + deck.title + '»'}>
        {cover ? <img src={cover} alt="" loading="lazy" /> : <span aria-hidden>
          {Array.from(deck.title.trim()).slice(0, 2).join('').toUpperCase()}
        </span>}
      </Link>
      <div className="learning-overview-content">
        <header className="learning-overview-deck-header">
          <div>
            <Typography.Title level={2}><Link to={deckRoute(deck.id)}>{deck.title}</Link></Typography.Title>
            {deck.description && <Typography.Text type="secondary" className="learning-overview-description">{deck.description}</Typography.Text>}
          </div>
          <div className="learning-overview-accuracy">
            <span><AimOutlined aria-hidden /> Точность с первой попытки</span>
            <strong>{deck.firstAccuracy === null ? '—' : deck.firstAccuracy + '%'}</strong>
          </div>
        </header>
        <dl className="learning-overview-figures">
          {figures.map(({ label, value, tone }) => <div key={label} data-tone={tone}>
            <dt>{label}</dt><dd>{value}</dd>
          </div>)}
        </dl>
        <div className="learning-overview-progress">
          <div className="learning-overview-caption">Прогресс по этапам интервального повторения</div>
          <ol aria-label="Распределение карточек по семи этапам">
            {stageLabels.map((label, index) => <li key={label} data-active={deck.stageCounts[index] > 0}
              title={stages[index] + ' · ' + deck.stageCounts[index]}>
              <span aria-hidden className="learning-overview-segment" />
              <span className="learning-overview-stage-label">{label}</span>
              <strong>{deck.stageCounts[index]}</strong>
            </li>)}
          </ol>
        </div>
      </div>
      <div className="learning-overview-actions">
        {deck.activeSession && <Button type="primary" className="learning-overview-resume" icon={<PlayCircleOutlined />}
          href={sessionRoute(deck.id, deck.activeSession)}>Продолжить последнюю сессию</Button>}
        {actions.map(({ list, label, count, tone, icon }) => <Button key={list} data-tone={tone} icon={icon}
          {...start(list, count)}>{label}</Button>)}
        <Button icon={<BookOutlined />} disabled={!deck.cardCount}
          href={deck.cardCount ? studyRoute(deck.id, 'flash', all) : undefined}>Карточки</Button>
        <Button icon={<BarChartOutlined />} href={deckRoute(deck.id, 'statistics')}>Статистика</Button>
      </div>
    </div>
  </Card>
}
