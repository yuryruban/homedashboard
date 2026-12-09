import { useState } from 'react'
import { CalendarOutlined, CheckCircleOutlined, ClockCircleOutlined, RightOutlined, WarningOutlined } from '@ant-design/icons'
import { useQuery } from '@tanstack/react-query'
import { Button, Card, Flex, Input, Tag, Typography } from 'antd'
import { Link, Navigate, useSearchParams } from 'react-router-dom'
import { EmptyState, Failure, Loading } from '../../../packages/ui'
import { useRuntime } from '../../../packages/ui/runtime'
import { stages } from '../contracts'
import type { DeckDetail, LearningCard, Review } from '../contracts'
import { normalize } from '../learning'
import { deckRoute, localDate, path, queryPrefix, todayDayName } from './api'

function historyRoute(deck: string, card?: string | null) {
  return deckRoute(deck, 'history') + (card ? '&card=' + encodeURIComponent(card) : '')
}

export function HistoryPage() {
  const [params] = useSearchParams()
  const deck = params.get('deck')
  return <Navigate replace to={deck ? historyRoute(deck, params.get('card')) : '/modules/learning/decks'} />
}

export function DeckHistory({ deck }: { deck: DeckDetail }) {
  const [params] = useSearchParams()
  const [search, setSearch] = useState('')
  const cards = [...deck.cards].sort((a, b) => (b.lastAt ?? '').localeCompare(a.lastAt ?? ''))
  const active = cards.find(card => card.id === params.get('card')) ?? cards[0]
  const query = normalize(search)
  const filtered = cards.filter(card => normalize(card.term).includes(query) || normalize(card.definition).includes(query))

  if (!active) return <EmptyState text="Добавьте карточки, чтобы отслеживать историю обучения" />
  return <div className="learning-history">
    <Card size="small" title="Карточки набора" className="learning-history-picker">
      <Input.Search value={search} onChange={event => setSearch(event.target.value)} allowClear
        aria-label="Поиск по карточкам" placeholder="Термин или определение" />
      <nav aria-label="История карточек" className="learning-history-choices">
        {filtered.map(card => <Link key={card.id} to={historyRoute(deck.id, card.id)}
          aria-current={card.id === active.id ? 'page' : undefined}>
          <span><strong>{card.term}</strong><small>{card.definition}</small></span>
          {card.lastAt ? <ClockCircleOutlined aria-label="Изучалась" /> : null}
        </Link>)}
        {!filtered.length && <Typography.Text type="secondary">Карточек не найдено</Typography.Text>}
      </nav>
    </Card>
    <CardHistory key={active.id} deck={deck} card={active} />
  </div>
}

const attempts = ['Определение по термину', 'Термин по определению', 'Ввод термина']

function CardHistory({ deck, card }: { deck: DeckDetail; card: LearningCard }) {
  const runtime = useRuntime()
  const [onlyErrors, setOnlyErrors] = useState(false)
  const result = useQuery({
    queryKey: [...queryPrefix, 'history', deck.id, card.id],
    queryFn: () => runtime.request<{ card: LearningCard; reviews: Review[] }>(
      path + '/' + encodeURIComponent(deck.id) + '/cards/' + encodeURIComponent(card.id) + '/history'),
  })
  const reviews = result.data?.reviews ?? []
  const visible = onlyErrors ? reviews.filter(review => review.hadError) : reviews
  return <div className="learning-history-main">
    <Card size="small">
      <Typography.Title level={2} className="learning-text">{card.term}</Typography.Title>
      <Typography.Paragraph type="secondary" className="learning-text">{card.definition}</Typography.Paragraph>
      <dl className="learning-history-summary">
        <div><dt>Интервал</dt><dd>{stages[card.stage - 1]}</dd></div>
        <div><dt>Последнее изучение</dt><dd>{localDate(card.lastAt, deck.timeZone)}</dd></div>
        <div><dt>Следующее повторение</dt><dd>{card.dueDay ? todayDayName(card.dueDay) : '—'}</dd></div>
        <div><dt>Ошибок</dt><dd>{card.errors}</dd></div>
      </dl>
    </Card>
    {result.error ? <Failure error={result.error} retry={() => void result.refetch()} />
      : result.isPending ? <Loading /> : (
        <Card size="small" title={'Сессии · ' + reviews.length} extra={reviews.length > 0 && (
          <Button size="small" aria-pressed={onlyErrors} type={onlyErrors ? 'primary' : 'default'}
            onClick={() => setOnlyErrors(value => !value)}>С ошибками</Button>
        )}>
          {visible.length ? <ol className="learning-history-timeline">{visible.map(review => (
            <li key={review.sessionId}><details>
              <summary>
                <RightOutlined className="learning-history-chevron" aria-hidden />
                <span className="learning-history-review-title">
                  <strong>{localDate(review.createdAt, deck.timeZone)}</strong>
                  <small>{review.fromStage === review.toStage
                    ? stages[review.toStage - 1] : stages[review.fromStage - 1] + ' → ' + stages[review.toStage - 1]}</small>
                </span>
                {review.hadError ? <Tag color="red" icon={<WarningOutlined />}>Были ошибки</Tag>
                  : <Tag color="green" icon={<CheckCircleOutlined />}>Без ошибок</Tag>}
              </summary>
              <div className="learning-history-attempts">
                <Typography.Text type="secondary"><CalendarOutlined /> Следующее повторение · {review.dueDay ? todayDayName(review.dueDay) : '—'}</Typography.Text>
                <ol>{review.attempts.map((attempt, index) => <li key={index}>
                  <span>{attempts[attempt.exercise - 1]}{!attempt.firstAttempt && ' · повторная попытка'}</span>
                  <Tag color={attempt.correct ? 'green' : 'red'}>{attempt.correct ? 'Верно' : 'Неверно'}</Tag>
                </li>)}</ol>
              </div>
            </details></li>
          ))}</ol> : <EmptyState text={onlyErrors ? 'Сессий с ошибками нет' : 'У этой карточки пока нет завершённых сессий'} />}
        </Card>
      )}
  </div>
}
