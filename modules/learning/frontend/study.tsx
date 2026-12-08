import { useEffect, useRef, useState } from 'react'
import { useMutation, useQuery } from '@tanstack/react-query'
import { Alert, Button, Card, Flex, Input, Progress, Typography } from 'antd'
import type { InputRef } from 'antd'
import { useLocation, useNavigate, useSearchParams } from 'react-router-dom'
import { EmptyState, Failure, Loading, Page } from '../../../packages/ui'
import { useRuntime } from '../../../packages/ui/runtime'
import { studyInput } from '../contracts'
import type { DeckSettings, Feedback, FlashSession, MemorySession, Question, StudyInput, StudyResponse } from '../contracts'
import { browserZone, deckRoute, path, queryPrefix, scoreItems, sessionRoute, useChange, useDeck } from './api'
import { commonKeys, keyboards, keyboardLanguage } from './keyboards'
import { deckBack, Metrics } from './shared'

const exerciseLabels = ['Выберите определение', 'Выберите термин', 'Введите термин']

export function StudyPage() {
  const [params] = useSearchParams()
  const location = useLocation()
  const deck = params.get('deck')
  const session = params.get('session')
  const flash = params.get('flash')
  const parsed = studyInput.safeParse({
    mode: params.get('mode'), zone: browserZone,
    target: location.state?.target ?? (params.has('selection') ? { kind: 'selection', ids: params.get('selection')!.split(',') }
      : params.has('stage') ? { kind: 'stage', stage: Number(params.get('stage')) }
      : { kind: 'list', list: params.get('list') ?? 'all' }),
  })
  if (!deck || (!session && !flash && !parsed.success)) return <Page title="Обучение">
    <EmptyState text="Выберите набор и режим обучения" action={<Button href="/modules/learning/decks">К наборам</Button>} />
  </Page>
  if (flash) return <ResumeFlash key={flash} deck={deck} id={flash} />
  return session ? <Resume key={session} deck={deck} id={session} />
    : <Start key={location.key} deck={deck} input={parsed.data!} />
}

function Start({ deck, input }: { deck: string; input: StudyInput }) {
  const runtime = useRuntime()
  const navigate = useNavigate()
  const detail = useDeck(deck)
  const requested = useRef(false)
  const start = useChange(() => runtime.request<StudyResponse>(path + '/' + deck + '/study', 'POST', input), response => {
    const url = response.mode === 'memory' ? sessionRoute(deck, response.session.id)
      : deckRoute(deck, 'study') + '&flash=' + response.session.id
    navigate(url, { replace: true })
  })
  useEffect(() => {
    if (requested.current || !detail.data || (input.mode === 'memory' && detail.data.activeSession)) return
    requested.current = true
    start.mutate()
  }, [detail.data, input.mode, start])
  const title = input.mode === 'flash' ? 'Карточки' : 'Запоминание'
  return <Page title={title} actions={deckBack(deck)}>
    {detail.error ? <Failure error={detail.error} retry={() => void detail.refetch()} /> :
      input.mode === 'memory' && detail.data?.activeSession
        ? <EmptyState text="В наборе есть незавершённая сессия" action={<Button type="primary"
          href={sessionRoute(deck, detail.data.activeSession)}>Продолжить запоминание</Button>} />
        : start.error ? <Failure error={start.error} retry={() => start.mutate()} /> : <Loading />}
  </Page>
}

function ResumeFlash({ deck, id }: { deck: string; id: string }) {
  const runtime = useRuntime()
  const endpoint = path + '/' + deck + '/flash/' + id
  const query = useQuery({ queryKey: [...queryPrefix, 'flash', id, deck],
    queryFn: () => runtime.request<FlashSession>(endpoint) })
  if (query.isPending) return <Loading />
  if (query.error) return <Page title="Карточки" actions={deckBack(deck)}>
    <Failure error={query.error} retry={() => void query.refetch()} />
  </Page>
  return <FlashCards session={query.data} endpoint={endpoint} deck={deck} />
}

function FlashCards({ session, endpoint, deck }: { session: FlashSession; endpoint: string; deck: string }) {
  const runtime = useRuntime()
  const { cards } = session
  const key = 'learning:flash:' + session.id
  const [index, setIndex] = useState(() => Math.max(0, Math.min(cards.length - 1, Number(sessionStorage.getItem(key)) || 0)))
  const [flipped, setFlipped] = useState(false)
  const [reverse, setReverse] = useState(false)
  const finish = useChange(() => runtime.request(endpoint, 'PUT'), () => sessionStorage.removeItem(key))
  const finished = session.completed || finish.isSuccess
  const touch = useRef<{ x: number; y: number } | null>(null)
  const swiped = useRef(false)
  function move(delta: number) {
    if (finish.isPending) return
    if (delta > 0 && index === cards.length - 1) { finish.mutate(); return }
    if (index + delta < 0) return
    setIndex(index + delta)
    sessionStorage.setItem(key, String(index + delta))
    setFlipped(false)
  }
  useEffect(() => {
    if (finished) return
    const key = (event: KeyboardEvent) => {
      if (event.altKey || event.ctrlKey || event.metaKey || (event.target instanceof HTMLElement &&
        (event.target.isContentEditable || event.target.closest('input, textarea, select')))) return
      if (event.key === 'ArrowRight' || event.key === 'ArrowLeft') {
        event.preventDefault()
        move(event.key === 'ArrowRight' ? 1 : -1)
      }
      if (event.code === 'Space' && !(event.target instanceof HTMLElement && event.target.closest('button, a'))) {
        event.preventDefault()
        setFlipped(value => !value)
      }
    }
    window.addEventListener('keydown', key)
    return () => window.removeEventListener('keydown', key)
  })
  const card = cards[index]
  return <Page title={finished ? 'Карточки просмотрены' : 'Карточки'} actions={deckBack(deck)}>
    <div className="learning-study">
      {finished ? <Card><Flex vertical gap={16}>
        <Typography.Text>Карточек просмотрено · {session.cardCount}</Typography.Text>
        <Button href={deckRoute(deck, 'statistics')}>Статистика набора</Button>
      </Flex></Card> : <Flex vertical gap={16}>
        <Flex justify="space-between" align="center" gap={8} wrap>
          <Typography.Text>{index + 1} / {cards.length}</Typography.Text>
          <Button size="small" onClick={() => { setReverse(value => !value); setFlipped(false) }}>
            {reverse ? 'Определение → термин' : 'Термин → определение'}
          </Button>
        </Flex>
        <Progress percent={Math.round((index + 1) / cards.length * 100)} showInfo={false} />
        <Button className="learning-flash" aria-label={(reverse !== flipped ? 'Определение. ' + card.definition : 'Термин. ' + card.term) + '. Перевернуть'}
          onPointerDown={event => {
            if (event.pointerType !== 'touch') return
            swiped.current = false
            touch.current = { x: event.clientX, y: event.clientY }
            event.currentTarget.setPointerCapture(event.pointerId)
          }}
          onPointerCancel={() => { touch.current = null; swiped.current = false }}
          onPointerUp={event => {
            if (!touch.current) return
            const dx = event.clientX - touch.current.x
            const dy = event.clientY - touch.current.y
            touch.current = null
            if (Math.abs(dx) > 45 && Math.abs(dx) > Math.abs(dy)) {
              swiped.current = true
              move(dx < 0 ? 1 : -1)
            }
          }}
          onClick={() => {
            if (!swiped.current) setFlipped(value => !value)
            swiped.current = false
          }} type={flipped ? 'dashed' : 'default'}>
          {reverse !== flipped ? card.definition : card.term}
        </Button>
        {finish.error && <Failure error={finish.error} retry={() => finish.mutate()} />}
        <Flex justify="space-between" gap={8} wrap>
          <Button disabled={index === 0 || finish.isPending} onClick={() => move(-1)}>Назад</Button>
          <Button type="primary" loading={finish.isPending} onClick={() => move(1)}>{index + 1 === cards.length ? 'Завершить' : 'Далее'}</Button>
        </Flex>
      </Flex>}
    </div>
  </Page>
}

function Resume({ deck, id }: { deck: string; id: string }) {
  const runtime = useRuntime()
  const endpoint = path + '/' + deck + '/sessions/' + id
  const query = useQuery({ queryKey: [...queryPrefix, 'session', id, deck],
    queryFn: () => runtime.request<MemorySession>(endpoint) })
  if (query.isPending) return <Loading />
  if (query.error) return <Page title="Запоминание" actions={deckBack(deck)}>
    <Failure error={query.error} retry={() => void query.refetch()} />
  </Page>
  return <Memorize initial={query.data} path={endpoint} deck={deck} />
}

function Memorize({ initial, path, deck }: { initial: MemorySession; path: string; deck: string }) {
  const runtime = useRuntime()
  const [session, setSession] = useState(initial)
  const [review, setReview] = useState<{ answer: string; feedback: Feedback; next: MemorySession } | null>(null)
  const send = useChange(({ sequence, answer }: { sequence: number; answer: string }) =>
    runtime.request<{ session: MemorySession; feedback: Feedback }>(path + '/answers', 'POST', { sequence, answer }))
  const refresh = useMutation({ mutationFn: () => runtime.request<MemorySession>(path), onSuccess: value => {
    setSession(value); setReview(null); send.reset()
  } })
  const question = session.question
  return <Page title={session.result ? 'Результаты сессии' : 'Запоминание'} actions={deckBack(deck)}>
    <div className="learning-study">
      {session.result ? <Flex vertical gap={16}>
        <Metrics items={[{ label: 'Карточек в сессии', value: session.result.cardCount },
          { label: 'Карточек с ошибками', value: session.result.errorCards }, ...scoreItems(session.result)]} />
        <Button href={deckRoute(deck, 'statistics')}>Статистика набора</Button>
      </Flex> : question && <Card>
        <Flex vertical gap={16}>
          <Flex justify="space-between" wrap gap={8}>
            <Typography.Text type="secondary">Этап {question.exercise} / 3{question.retry ? ' · Работа над ошибками' : ''}</Typography.Text>
            <Typography.Text>{session.done + 1} / {session.total}</Typography.Text>
          </Flex>
          <Progress showInfo={false} percent={Math.round((session.done + (review ? 1 : 0)) / session.total * 100)} />
          <Typography.Title level={4} style={{ margin: 0 }}>{exerciseLabels[question.exercise - 1]}</Typography.Title>
          <Typography.Text strong className="learning-text">{question.prompt}</Typography.Text>
          <Answer key={question.sequence} question={question} keyboard={session.keyboard} review={review}
            loading={send.isPending} submit={answer => send.mutate({ sequence: question.sequence, answer }, {
              onSuccess: value => setReview({ answer, feedback: value.feedback, next: value.session }),
            })} />
          {send.error && <Failure error={send.error} retry={() => refresh.mutate()} />}
          {refresh.error && <Failure error={refresh.error} retry={() => refresh.mutate()} />}
          {review && <Flex vertical gap={12}>
            <Alert showIcon type={review.feedback.correct ? 'success' : 'error'} message={review.feedback.correct ? 'Верно' : 'Неверно'}
              description={!review.feedback.correct && <Typography.Text className="learning-text">
                Правильный ответ · {review.feedback.correctAnswer}
              </Typography.Text>} />
            <Button autoFocus type="primary" onClick={() => { setSession(review.next); setReview(null); send.reset() }}>
              {review.next.result ? 'К результатам' : 'Далее'}
            </Button>
          </Flex>}
        </Flex>
      </Card>}
    </div>
  </Page>
}

function Answer({ question, keyboard, review, loading, submit }: {
  question: Question; keyboard: DeckSettings['keyboard']; review: { answer: string } | null
  loading: boolean; submit: (answer: string) => void
}) {
  const input = useRef<InputRef>(null)
  const caret = useRef<[number, number] | null>(null)
  const [value, setValue] = useState('')
  useEffect(() => {
    if (!caret.current) return
    input.current?.input?.setSelectionRange(...caret.current)
    caret.current = null
  }, [value])
  if (question.exercise !== 3) return <Flex vertical gap={8}>{question.options.map(option => (
    <Button className="learning-choice" key={option} disabled={loading || !!review} type={review?.answer === option ? 'primary' : 'default'}
      onClick={() => submit(option)}>{option}</Button>
  ))}</Flex>
  const type = (key: string | null) => {
    const element = input.current?.input
    if (!element) return
    const start = element.selectionStart ?? value.length
    const end = element.selectionEnd ?? start
    const removeFrom = key === null && start === end ? Math.max(0, start - 1) : start
    const next = value.slice(0, removeFrom) + (key ?? '') + value.slice(end)
    if (next.length > 4000) return
    const nextCaret = removeFrom + (key?.length ?? 0)
    caret.current = [nextCaret, nextCaret]
    setValue(next)
  }
  return <Flex vertical gap={12}>
    <Input ref={input} value={value} readOnly={loading || !!review} maxLength={4000}
      aria-label="Введите термин" autoComplete="off" onChange={event => setValue(event.target.value)}
      onPressEnter={event => { if (!event.nativeEvent.isComposing && !loading && !review && value.trim()) submit(value) }} />
    {!review && <>
      <div aria-label={keyboardLanguage[keyboard] + ' экранная клавиатура'} role="group">
        <Flex vertical gap={4}>{[...keyboards[keyboard], commonKeys].map(row => <div key={row} className="learning-keyboard">
          {row.split(' ').map(key => <Button key={key} disabled={loading} onMouseDown={event => event.preventDefault()}
            onClick={() => type(key)}>{key}</Button>)}
        </div>)}</Flex>
        <Flex gap={8} style={{ marginTop: 8 }}>
          <Button style={{ flex: 1 }} disabled={loading} onMouseDown={event => event.preventDefault()} onClick={() => type(' ')}>Пробел</Button>
          <Button disabled={loading} onMouseDown={event => event.preventDefault()} onClick={() => type(null)}>Удалить символ</Button>
        </Flex>
      </div>
      <Button type="primary" disabled={!value.trim()} loading={loading} onClick={() => submit(value)}>Проверить</Button>
    </>}
  </Flex>
}
