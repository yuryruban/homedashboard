import { AimOutlined, AppstoreOutlined, CalendarOutlined, CheckOutlined, ClockCircleOutlined, FireOutlined,
  PlayCircleOutlined, ThunderboltOutlined, WarningOutlined } from '@ant-design/icons'
import { Button, Card, Progress, Typography, theme } from 'antd'
import { stages } from '../contracts'
import type { DeckDetail } from '../contracts'
import { sessionRoute, useDeckStatistics } from './api'

import { useQuickStudy } from './shared'

export function DeckSummary({ deck }: { deck: DeckDetail }) {
  const stats = useDeckStatistics(deck.id)
  const { token } = theme.useToken()
  const learnedPercent = deck.cardCount ? Math.round(100 * deck.learnedCount / deck.cardCount) : 0
  const metrics = [
    { label: 'Всего карточек', count: deck.cardCount, icon: <AppstoreOutlined />, color: token.colorTextSecondary },
    { label: 'Неизученные', count: deck.stageCounts[0], icon: <ClockCircleOutlined />, color: token.colorTextSecondary },
    { label: 'Повторение сегодня', count: deck.todayCount, icon: <CalendarOutlined />, color: token.colorPrimary },
    { label: 'Просроченные', count: deck.overdueCount, icon: <WarningOutlined />, color: token.colorError },
    { label: 'Повторение завтра', count: deck.tomorrowCount, icon: <CalendarOutlined />, color: token.colorPrimary },
    { label: 'Изученные', count: deck.learnedCount, icon: <CheckOutlined />, color: token.colorSuccess },
  ]
  return <>
    <div className="learning-detail-summary">
      <Card size="small" className="learning-detail-progress">
        <div className="learning-detail-progress-body">
          <Progress type="circle" percent={learnedPercent} strokeColor={token.colorSuccess}
            size={110} format={percent => <span className="learning-detail-ring-label"><strong>{percent}%</strong><small>изучено</small></span>} />
          <div className="learning-detail-progress-copy">
            <Typography.Title level={2}>Прогресс набора</Typography.Title>
            <Typography.Text type="secondary">{deck.learnedCount} из {deck.cardCount} карточек изучено</Typography.Text>
            <Progress percent={learnedPercent} showInfo={false} strokeColor={token.colorSuccess} />
            <div className="learning-detail-progress-stats">
              <div><span><AimOutlined /> С первой попытки</span><strong>{deck.firstAccuracy === null ? '—' : deck.firstAccuracy + '%'}</strong></div>
              <div><span><AppstoreOutlined /> Сессий</span><strong>{stats.data?.completedSessions ?? '—'}</strong></div>
              <div><span><FireOutlined /> Дней подряд</span><strong>{stats.data?.streak ?? '—'}</strong></div>
            </div>
          </div>
        </div>
      </Card>
      <Card size="small" className="learning-detail-intervals" title={'Распределение по интервалам · ' + deck.cardCount}>
        <ol aria-label="Семь этапов интервального повторения">
          {stages.map((stage, index) => {
            const color = index === 0 ? token.colorTextSecondary : index === 6 ? token.colorSuccess : token.colorPrimary
            return <li key={stage} style={{
              background: 'color-mix(in srgb, ' + color + ' 16%, ' + token.colorBgContainer + ')',
              borderColor: 'color-mix(in srgb, ' + color + ' 33%, ' + token.colorBorderSecondary + ')',
            }}>
              <span className="learning-detail-stage-number">{index + 1}</span>
              <small>{stage}</small><strong>{deck.stageCounts[index]}</strong>
            </li>
          })}
        </ol>
      </Card>
    </div>
    <div className="learning-detail-metrics">
      {metrics.map(({ label, count, icon, color }) => <Card key={label} size="small">
        <div className="learning-detail-metric">
          <span aria-hidden style={{ color, background: 'color-mix(in srgb, ' + color + ' 16%, transparent)' }}>{icon}</span>
          <div><small>{label}</small><strong>{count}</strong></div>
        </div>
      </Card>)}
    </div>
  </>
}

export function DeckQuickStart({ deck, controls }: { deck: DeckDetail; controls?: React.ReactNode }) {
  const start = useQuickStudy(deck.id)
  const actions = [
    { list: 'new', label: 'Учить неизученные', count: deck.stageCounts[0], icon: <PlayCircleOutlined /> },
    { list: 'today', label: 'Повторить сегодня', count: deck.todayCount, icon: <CalendarOutlined /> },
    { list: 'overdue', label: 'Повторить просроченные', count: deck.overdueCount, icon: <WarningOutlined /> },
    { list: 'tomorrow', label: 'Повторить завтра', count: deck.tomorrowCount, icon: <CalendarOutlined /> },
    { list: 'all', label: 'Учить все карточки', count: deck.cardCount, icon: <AppstoreOutlined /> },
  ] as const
  return <Card size="small" className="learning-detail-quick">
    <header><ThunderboltOutlined /><div><Typography.Title level={2}>Быстрый старт</Typography.Title>
      <Typography.Text type="secondary">Выберите карточки для запоминания</Typography.Text></div></header>
    <div className="learning-detail-quick-actions">
      {actions.map(({ list, label, count, icon }) => <Button key={list} type={list === 'new' ? 'primary' : 'default'}
        icon={icon} danger={list === 'overdue'} {...start(list, count)}>
        <span>{label}<small>{count} в категории</small></span>
      </Button>)}
      {deck.activeSession && <Button icon={<PlayCircleOutlined />} href={sessionRoute(deck.id, deck.activeSession)}>
        Продолжить незавершённую сессию
      </Button>}
    </div>
    {controls}
  </Card>
}
