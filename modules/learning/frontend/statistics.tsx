import { useQuery } from '@tanstack/react-query'
import { Button, Card, Flex, Progress, Table, Tag, Typography } from 'antd'
import { Link, useSearchParams } from 'react-router-dom'
import { EmptyState, Failure, Loading, Page } from '../../../packages/ui'
import { useRuntime } from '../../../packages/ui/runtime'
import { stages } from '../contracts'
import type { DeckDetail, LearningCard, Review, Statistics } from '../contracts'
import { inList } from '../learning'
import { calendarQuery, deckRoute, localDate, path, queryPrefix, scoreItems, todayDayName, useDeck } from './api'
import { deckBack, DueTag, Metrics, StudyActions } from './shared'

export function StatisticsPage() {
  const [params] = useSearchParams()
  const id = params.get('deck')
  const runtime = useRuntime()
  const deck = useDeck(id)
  const stats = useQuery({
    queryKey: [...queryPrefix, 'statistics', id, calendarQuery], enabled: !!id,
    queryFn: () => runtime.request<Statistics>(path + '/' + encodeURIComponent(id!) + '/statistics' + calendarQuery),
    refetchInterval: 60000,
  })
  if (!id) return <EmptyState text="Выберите набор" action={<Button href="/modules/learning/decks">К наборам</Button>} />
  const error = deck.error ?? stats.error
  return <Page title={deck.data ? 'Статистика · ' + deck.data.title : 'Статистика'} actions={deckBack(id)}>
    {error ? <Failure error={error} retry={() => { void deck.refetch(); void stats.refetch() }} />
      : !deck.data || !stats.data ? <Loading /> : <StatisticsBody deck={deck.data} stats={stats.data} />}
  </Page>
}

function StatisticsBody({ deck, stats }: { deck: DeckDetail; stats: Statistics }) {
  const newCards = deck.cards.filter(card => card.stage === 1).length
  const learned = deck.cards.filter(card => card.stage === 7).length
  const learnedPercent = deck.cardCount ? Math.round(100 * learned / deck.cardCount) : 0
  return <Flex vertical gap={20}>
    <Metrics items={[
      { label: 'Карточек', value: deck.cardCount },
      { label: 'Изучено', value: learned + ' · ' + learnedPercent + '%' },
      { label: 'Неизученные', value: newCards },
      { label: 'В процессе', value: deck.cardCount - newCards - learned },
      { label: 'Сегодня', value: deck.cards.filter(card => inList(card, 'today', deck.today)).length },
      { label: 'Завтра', value: deck.cards.filter(card => inList(card, 'tomorrow', deck.today)).length },
      { label: 'Просрочено', value: deck.cards.filter(card => inList(card, 'overdue', deck.today)).length },
      { label: 'Завершённые сессии', value: stats.completedSessions },
      { label: 'Дней подряд', value: stats.streak }, ...scoreItems(stats),
    ]} />
    <section aria-labelledby="learning-board">
      <Typography.Title level={3} id="learning-board" style={{ marginTop: 0 }}>Интервальное повторение</Typography.Title>
      <div className="learning-board" tabIndex={0} aria-label="Семь этапов интервального повторения">
        {stages.map((stage, index) => {
          const cards = deck.cards.filter(card => card.stage === index + 1)
          return <Card size="small" key={stage} title={stage + ' · ' + cards.length}>
            <Flex vertical gap={12}>
              <StudyActions deck={deck.id} target={{ kind: 'stage', stage: index + 1 }} disabled={!cards.length} />
              {cards.map(card => <Card key={card.id} size="small" styles={{ body: { padding: 8 } }}>
                <Flex vertical gap={4}>
                  <Typography.Text strong className="learning-text">{card.term}</Typography.Text>
                  <Typography.Text className="learning-text">{card.definition}</Typography.Text>
                  <div><DueTag card={card} today={deck.today} /></div>
                  <Typography.Text type="secondary">Последнее · {localDate(card.lastAt, deck.timeZone)}</Typography.Text>
                  <Typography.Text type="secondary">Повторение · {card.dueDay ? todayDayName(card.dueDay) : '—'}</Typography.Text>
                  <Link to={deckRoute(deck.id, 'history') + '&card=' + card.id}>История</Link>
                </Flex>
              </Card>)}
            </Flex>
          </Card>
        })}
      </div>
    </section>
    <div className="learning-dates">
      <Card title="Динамика обучения">
        {stats.activity.length ? <Table size="small" rowKey="day" dataSource={[...stats.activity].reverse()}
          pagination={{ pageSize: 10, showSizeChanger: false, size: 'small', simple: true }} columns={[
            { title: 'День', dataIndex: 'day', render: todayDayName },
            { title: 'Пройдено', dataIndex: 'reviewed' }, { title: 'Изучено', dataIndex: 'learned' },
          ]} /> : <EmptyState text="Пока нет завершённых сессий" />}
      </Card>
      <Card title="Прогноз на 30 дней">
        <Forecast data={stats.forecast} />
      </Card>
      <Card title="Карточки с ошибками">
        {stats.difficult.length ? <Table size="small" rowKey="id" dataSource={stats.difficult}
          pagination={{ pageSize: 10, showSizeChanger: false, size: 'small', simple: true }} columns={[
            { title: 'Термин', dataIndex: 'term', render: (term, card) =>
              <Link className="learning-text" to={deckRoute(deck.id, 'history') + '&card=' + card.id}>{term}</Link> },
            { title: 'Ошибок', dataIndex: 'errors' },
          ]} /> : <EmptyState text="Пока нет ошибок" />}
      </Card>
    </div>
  </Flex>
}

function Forecast({ data }: { data: Statistics['forecast'] }) {
  const max = Math.max(1, ...data.map(row => row.count))
  return <Flex vertical gap={4}>{data.map(row => <div key={row.day} className="learning-chart-row">
    <Typography.Text type="secondary">{todayDayName(row.day)}</Typography.Text>
    <Progress percent={row.count / max * 100} showInfo={false} aria-label={todayDayName(row.day) + ', повторений ' + row.count} />
    <Typography.Text>{row.count}</Typography.Text>
  </div>)}</Flex>
}

export function HistoryPage() {
  const [params] = useSearchParams()
  const deckId = params.get('deck')
  const cardId = params.get('card')
  const deck = useDeck(deckId)
  const runtime = useRuntime()
  const result = useQuery({ queryKey: [...queryPrefix, 'history', deckId, cardId], enabled: !!(deckId && cardId),
    queryFn: () => runtime.request<{ card: LearningCard; reviews: Review[] }>(
      path + '/' + encodeURIComponent(deckId!) + '/cards/' + encodeURIComponent(cardId!) + '/history') })
  if (!deckId || !cardId) return <EmptyState text="Выберите карточку" action={<Button href="/modules/learning/decks">К наборам</Button>} />
  const zone = deck.data?.timeZone ?? 'UTC'
  const error = deck.error ?? result.error
  return <Page title="История обучения" actions={deckBack(deckId)}>
    {error ? <Failure error={error} retry={() => { void deck.refetch(); void result.refetch() }} />
      : !result.data || !deck.data ? <Loading /> : <Flex vertical gap={12}>
      <Card title={<span className="learning-text">{result.data.card.term}</span>}>
        <Flex vertical gap={8}>
          <Typography.Text className="learning-text">{result.data.card.definition}</Typography.Text>
          <Typography.Text>Этап · {stages[result.data.card.stage - 1]}</Typography.Text>
          <Typography.Text>Повторение · {result.data.card.dueDay ? todayDayName(result.data.card.dueDay) : '—'}</Typography.Text>
        </Flex>
      </Card>
      {result.data.reviews.length ? result.data.reviews.map(review => <Card key={review.sessionId} size="small"
        title={localDate(review.createdAt, zone)}>
        <Flex vertical gap={8}>
          <Typography.Text>{stages[review.fromStage - 1]} → {stages[review.toStage - 1]}</Typography.Text>
          <Typography.Text>Следующее повторение · {review.dueDay ? todayDayName(review.dueDay) : '—'}</Typography.Text>
          <div>{review.hadError ? <Tag color="red">Были ошибки</Tag> : <Tag color="green">Без ошибок</Tag>}</div>
          {review.attempts.map((attempt, index) => <Flex key={index} gap={8} wrap>
            <Typography.Text>Этап {attempt.exercise}{!attempt.firstAttempt && ' · повтор'}</Typography.Text>
            <Tag color={attempt.correct ? 'green' : 'red'}>{attempt.correct ? 'Верно' : 'Неверно'}</Tag>
          </Flex>)}
        </Flex>
      </Card>) : <EmptyState text="Карточка ещё не проходила запоминание" />}
    </Flex>}
  </Page>
}
