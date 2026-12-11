import { useEffect, useRef, useState } from 'react'
import { useMutation, useQuery } from '@tanstack/react-query'
import { Alert, Button, Card, Flex, Input, Progress, Select, Typography } from 'antd'
import { ArrowLeftOutlined, ArrowRightOutlined, CheckCircleFilled, CheckOutlined, ClockCircleOutlined,
  CloseCircleFilled, CloseCircleOutlined, AppstoreOutlined, GlobalOutlined, InfoCircleOutlined, RetweetOutlined } from '@ant-design/icons'
import type { InputRef } from 'antd'
import { useLocation, useNavigate, useSearchParams } from 'react-router-dom'
import { EmptyState, Failure, Loading, Page } from '../../../packages/ui'
import { useRuntime } from '../../../packages/ui/runtime'
import { listLabels, lists, stages, studyInput } from '../contracts'
import type { DeckSettings, Feedback, FlashSession, MemorySession, Question, StudyInput, Target, StudyResponse } from '../contracts'
import { browserZone, deckRoute, path, queryPrefix, scoreItems, sessionRoute, useChange, useDeck } from './api'
import { selectCards } from '../learning'
import { commonKeys, keyboards, keyboardLanguage } from './keyboards'
import { Metrics } from './shared'
import { exerciseNames, FocusPanel, SessionCategory, SessionPanel, StudyLayout, StudyMetric, StudySteps } from './study-layout'

export function StudyPage() {
  const [params] = useSearchParams()
  const location = useLocation()
  const deck = params.get('deck')
  const session = params.get('session')
  const flash = params.get('flash')
  const parsed = studyInput.safeParse({
    mode: params.get('mode'), zone: browserZone,
    target: location.state?.target ?? (params.has('selection') ? { kind: 'selection', ids: params.get('selection')!.split(',') }
      : params.has('date') ? { kind: 'date', day: params.get('date') }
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
  const [target, setTarget] = useState<Target>(input.target)
  const start = useChange(() => runtime.request<StudyResponse>(path + '/' + deck + '/study', 'POST', { ...input, target }), response => {
    const url = response.mode === 'memory' ? sessionRoute(deck, response.session.id)
      : deckRoute(deck, 'study') + '&flash=' + response.session.id
    navigate(url, { replace: true })
  })
  const title = input.mode === 'flash' ? 'Карточки' : 'Запоминание'
  const data = detail.data
  const limit = input.mode === 'flash' ? data?.settings.flashLimit : data?.settings.memoryLimit
  const available = data ? selectCards(data.cards, target, data.today, null, false).length : 0
  const count = Math.min(available, limit ?? available)
  const active = input.mode === 'memory' ? data?.activeSession : null
  const original = input.target
  const originalKey = original.kind === 'list' ? original.list : original.kind
  const currentKey = target.kind === 'list' ? target.list : target.kind
  const options = [
    ...lists.map(list => ({ value: list, label: listLabels[list] })),
    ...(original.kind === 'stage' ? [{ value: 'stage', label: 'Интервал · ' + stages[original.stage - 1] }] : []),
    ...(original.kind === 'selection' ? [{ value: 'selection', label: 'Выбранные вручную' }] : []),
    ...(original.kind === 'date' ? [{ value: 'date', label: 'Повторения на ' + original.day }] : []),
  ]
  return <StudyLayout deck={deck} name={data?.title} title={'Начать · ' + title}>
    <div className="learning-study">
      {detail.error ? <Failure error={detail.error} retry={() => void detail.refetch()} /> :
        !data ? <Loading /> : <Card title={data.title}>
          <Flex vertical gap={16}>
            <label htmlFor="learning-scenario">Категория карточек</label>
            <Select id="learning-scenario" value={currentKey} options={options} disabled={start.isPending}
              onChange={value => setTarget(value === originalKey ? original : { kind: 'list', list: value as typeof lists[number] })} />
            <Typography.Text strong>Карточек в сессии · {count}{count < available && ' из ' + available}</Typography.Text>
            {input.mode === 'memory' && <>
              <Typography.Text strong>Три этапа запоминания</Typography.Text>
              <ol style={{ margin: 0, paddingInlineStart: 24, fontSize: 12 }}>
                <li style={{ fontSize: 6 }}>Выберите определение по термину</li><li>Выберите термин по определению</li>
                <li>Введите термин самостоятельно</li>
              </ol>
              <Typography.Text type="secondary">Карточки с ошибками повторяются до правильного ответа.</Typography.Text>
              {currentKey === 'tomorrow' && <Alert type="info" showIcon
                title="Досрочное успешное повторение сохраняет текущий интервал." />}
            </>}
            {active && <Alert type="info" showIcon title="В наборе есть незавершённая сессия"
              action={<Button href={sessionRoute(deck, active)}>Продолжить</Button>} />}
            {count === 0 && <Typography.Text type="secondary">В этой категории пока нет карточек.</Typography.Text>}
            {start.error && <Failure error={start.error} />}
            <Button type="primary" disabled={!count || !!active} loading={start.isPending} onClick={() => start.mutate()}>
              Начать
            </Button>
          </Flex>
        </Card>}
    </div>
  </StudyLayout>
}

function ResumeFlash({ deck, id }: { deck: string; id: string }) {
  const runtime = useRuntime()
  const endpoint = path + '/' + deck + '/flash/' + id
  const query = useQuery({ queryKey: [...queryPrefix, 'flash', id, deck],
    queryFn: () => runtime.request<FlashSession>(endpoint) })
  if (query.isPending) return <Loading />
  if (query.error) return <StudyLayout deck={deck} title="Карточки">
    <Failure error={query.error} retry={() => void query.refetch()} />
  </StudyLayout>
  return <FlashCards session={query.data} endpoint={endpoint} deck={deck} />
}

function FlashCards({ session, endpoint, deck }: { session: FlashSession; endpoint: string; deck: string }) {
  const runtime = useRuntime()
  const detail = useDeck(deck)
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
  return <StudyLayout deck={deck} name={detail.data?.title} title={finished ? 'Карточки просмотрены' : 'Карточки'}>
    <div className={finished ? 'learning-study' : 'learning-study-main'}>
      {!finished && <Card className="learning-study-panel">
        <div className="learning-study-strip learning-study-strip-flash">
          <StudyMetric title="Текущая карточка" value={(index + 1) + ' из ' + cards.length} icon={<AppstoreOutlined />} />
          <StudyMetric title="Осталось" value={cards.length - index} />
          <Button icon={<RetweetOutlined />} onClick={() => { setReverse(value => !value); setFlipped(false) }}>
            {reverse ? 'Определение → термин' : 'Термин → определение'}
          </Button>
        </div>
      </Card>}
      {finished ? <Card><Flex vertical gap={16}>
        <Typography.Text>Карточек просмотрено · {session.cardCount}</Typography.Text>
        <Button href={deckRoute(deck, 'statistics')}>Статистика набора</Button>
      </Flex></Card> : <div className="learning-study-grid"><Card className="learning-study-panel"><Flex vertical gap={16}>
        <Flex justify="space-between" align="center" gap={8} wrap>
          <Typography.Text type="secondary">{reverse !== flipped ? 'Определение' : 'Термин'}</Typography.Text>
          <Typography.Text strong>{index + 1} из {cards.length}</Typography.Text>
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
        <Typography.Text type="secondary"><InfoCircleOutlined /> Нажмите на карточку, чтобы перевернуть её.</Typography.Text>
        {finish.error && <Failure error={finish.error} retry={() => finish.mutate()} />}
        <Flex justify="space-between" gap={8} wrap>
          <Button icon={<ArrowLeftOutlined />} disabled={index === 0 || finish.isPending} onClick={() => move(-1)}>Назад</Button>
          <Button icon={<ArrowRightOutlined />} type="primary" loading={finish.isPending} onClick={() => move(1)}>{index + 1 === cards.length ? 'Завершить' : 'Далее'}</Button>
        </Flex>
      </Flex></Card><aside className="learning-study-aside"><SessionPanel count={cards.length} done={index} />
        <FocusPanel deck={detail.data} /></aside></div>}
    </div>
  </StudyLayout>
}

function Resume({ deck, id }: { deck: string; id: string }) {
  const runtime = useRuntime()
  const endpoint = path + '/' + deck + '/sessions/' + id
  const query = useQuery({ queryKey: [...queryPrefix, 'session', id, deck],
    queryFn: () => runtime.request<MemorySession>(endpoint) })
  if (query.isPending) return <Loading />
  if (query.error) return <StudyLayout deck={deck} title="Запоминание">
    <Failure error={query.error} retry={() => void query.refetch()} />
  </StudyLayout>
  return <Memorize initial={query.data} path={endpoint} deck={deck} />
}

function Memorize({ initial, path, deck }: { initial: MemorySession; path: string; deck: string }) {
  const runtime = useRuntime()
  const detail = useDeck(deck)
  const [session, setSession] = useState(initial)
  const [review, setReview] = useState<{ answer: string; feedback: Feedback; next: MemorySession } | null>(null)
  const send = useChange(({ sequence, answer }: { sequence: number; answer: string }) =>
    runtime.request<{ session: MemorySession; feedback: Feedback }>(path + '/answers', 'POST', { sequence, answer }))
  const refresh = useMutation({ mutationFn: () => runtime.request<MemorySession>(path), onSuccess: value => {
    setSession(value); setReview(null); send.reset()
  } })
  const question = session.question
  const answered = Number(review?.feedback.correct ?? false)
  const remaining = Math.max(0, session.total - session.done + session.pendingRetries
    - (question?.retry ? session.total - session.done : 0) - answered)
  const estimatedSeconds = question ? remaining * (question.exercise === 3 ? 16 : 8)
    + session.cardCount * (question.exercise === 1 ? 24 : question.exercise === 2 ? 16 : 0) : 0
  const errors = review?.next.incorrect ?? session.incorrect
  const retries = Math.max(0, session.pendingRetries + (review && !review.feedback.correct && !question?.retry ? 1 : 0)
    - (question?.retry ? answered : 0))
  return <StudyLayout deck={deck} name={detail.data?.title} title={session.result ? 'Результаты сессии' : 'Запоминание'}>
    {session.result ? <div className="learning-study"><Flex vertical gap={16}>
      <Metrics items={[{ label: 'Карточек в сессии', value: session.result.cardCount },
        { label: 'Карточек с ошибками', value: session.result.errorCards }, ...scoreItems(session.result)]} />
      <Button href={deckRoute(deck, 'statistics')}>Статистика набора</Button>
    </Flex></div> : question && <div className="learning-study-main">
      <Card className="learning-study-panel">
        <div className="learning-study-strip">
          <StudyMetric title={'Этап ' + question.exercise + ' из 3'} value={'Вопрос ' + (session.done + 1) + ' из ' + session.total} />
          <div className="learning-study-category"><SessionCategory target={session.target} />
            {question.retry && <Typography.Text type="secondary">Работа над ошибками</Typography.Text>}</div>
          <StudyMetric title="Осталось карточек" value={remaining} icon={<AppstoreOutlined />} />
          <StudyMetric title="Ошибок в сессии" value={errors} icon={<CloseCircleOutlined className="learning-study-error" />} />
          <StudyMetric title="Примерное время" value={estimatedSeconds ? '≈ ' + Math.ceil(estimatedSeconds / 60) + ' мин' : '—'} icon={<ClockCircleOutlined />} />
        </div>
      </Card>
      <StudySteps exercise={question.exercise} />
      <div className="learning-study-grid">
        <Card className="learning-study-panel learning-study-question">
          <div className="learning-study-question-line"><span>Этап {question.exercise} из 3 · {exerciseNames[question.exercise - 1]}</span>
            <strong>{session.done + 1} из {session.total}</strong></div>
          <Progress showInfo={false} percent={(session.done + 1) / session.total * 100} />
          <Typography.Title level={2} className="learning-study-prompt learning-text">{question.prompt}</Typography.Title>
          {review && <Alert className="learning-study-feedback" showIcon type={review.feedback.correct ? 'success' : 'error'}
            title={review.feedback.correct ? 'Верно' : <span>Ошибка. Верный ответ: <strong>{review.feedback.correctAnswer}</strong>. Карточка будет повторена на этом этапе.</span>} />}
          <Answer key={question.sequence} question={question} keyboard={session.keyboard} review={review}
            loading={send.isPending} submit={answer => send.mutate({ sequence: question.sequence, answer }, {
              onSuccess: value => setReview({ answer, feedback: value.feedback, next: value.session }),
            })} />
          {send.error && <Failure error={send.error} retry={() => refresh.mutate()} />}
          {refresh.error && <Failure error={refresh.error} retry={() => refresh.mutate()} />}
          {review && <div className="learning-study-next">
            <Button autoFocus type="primary" onClick={() => { setSession(review.next); setReview(null); send.reset() }}>
              {review.next.result ? 'К результатам' : 'Далее'}
            </Button>
          </div>}
          {question.exercise !== 3 && <footer><InfoCircleOutlined /> Если вы ошибётесь, карточка попадёт в повтор этого этапа.</footer>}
        </Card>
        <aside className="learning-study-aside">
          <SessionPanel count={session.cardCount} done={session.cardCount - remaining} errors={errors} retries={retries} />
          <FocusPanel deck={detail.data} typing={question.exercise === 3} />
        </aside>
      </div>
    </div>}
  </StudyLayout>
}

function Answer({ question, keyboard, review, loading, submit }: {
  question: Question; keyboard: DeckSettings['keyboard']; review: { answer: string; feedback: Feedback } | null
  loading: boolean; submit: (answer: string) => void
}) {
  const input = useRef<InputRef>(null)
  const caret = useRef<[number, number] | null>(null)
  const [value, setValue] = useState('')
  const [language, setLanguage] = useState(keyboard)
  const [symbols, setSymbols] = useState(false)
  const [upper, setUpper] = useState(false)
  const busy = loading || !!review
  useEffect(() => {
    if (!caret.current) return
    input.current?.input?.setSelectionRange(...caret.current)
    caret.current = null
  }, [value])
  useEffect(() => {
    if (question.exercise === 3 || busy) return
    const press = (event: KeyboardEvent) => {
      if (event.repeat || event.ctrlKey || event.metaKey || event.altKey ||
        (event.target instanceof HTMLElement && event.target.closest('input, textarea, select, [contenteditable]'))) return
      if (!/^[1-4]$/.test(event.key)) return
      const option = question.options[Number(event.key) - 1]
      if (option === undefined) return
      event.preventDefault()
      submit(option)
    }
    window.addEventListener('keydown', press)
    return () => window.removeEventListener('keydown', press)
  }, [question, busy, submit])
  if (question.exercise !== 3) return <div className="learning-study-choices">
    {question.options.map((option, index) => {
      const state = review?.feedback.correctAnswer === option ? 'correct' : review?.answer === option ? 'wrong' : undefined
      return <Button className="learning-choice" key={option} disabled={busy} data-result={state}
        onClick={() => submit(option)}>
        <span className="learning-choice-indicator">{state === 'correct' ? <CheckCircleFilled aria-label="Верный ответ" /> :
          state === 'wrong' ? <CloseCircleFilled aria-label="Неверный ответ" /> : null}</span>
        <span>{option}</span><kbd>{index + 1}</kbd>
      </Button>
    })}
  </div>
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
  const rows = symbols ? [commonKeys] : keyboards[language]
  return <Flex vertical gap={12}>
    <Input ref={input} className="learning-study-input" value={value} readOnly={busy} maxLength={4000}
      status={review && !review.feedback.correct ? 'error' : undefined}
      aria-label="Введите термин" placeholder="Введите термин" autoComplete="off" onChange={event => setValue(event.target.value)}
      onPressEnter={event => { if (!event.nativeEvent.isComposing && !busy && value.trim()) submit(value) }} />
    {!review && <>
      <Typography.Text type="secondary"><InfoCircleOutlined /> Используйте экранную клавиатуру или ввод с клавиатуры устройства.</Typography.Text>
      <div aria-label={keyboardLanguage[language] + ' экранная клавиатура'} role="group">
        <Flex vertical gap={5} className="learning-study-keyboard-rows">{rows.map(row => <div key={row} className="learning-keyboard">
          {row.split(' ').map(key => <Button key={key} disabled={loading} onMouseDown={event => event.preventDefault()}
            onClick={() => type(upper && !symbols ? key.toUpperCase() : key)}>{upper && !symbols ? key.toUpperCase() : key}</Button>)}
        </div>)}</Flex>
        <div className="learning-study-key-controls">
          <Button aria-label="Верхний регистр" aria-pressed={upper} type={upper ? 'primary' : 'default'} disabled={loading}
            onMouseDown={event => event.preventDefault()} onClick={() => setUpper(!upper)}>⇧</Button>
          <Button aria-label="Цифры и символы" aria-pressed={symbols} disabled={loading}
            onMouseDown={event => event.preventDefault()} onClick={() => setSymbols(!symbols)}>{symbols ? 'АБВ' : '123'}</Button>
          <Button icon={<GlobalOutlined />} aria-label={'Сменить раскладку. ' + keyboardLanguage[language]} disabled={loading}
            onMouseDown={event => event.preventDefault()} onClick={() => {
              const languages = ['ru', 'en', 'hy'] as const
              setLanguage(languages[(languages.indexOf(language) + 1) % languages.length])
              setSymbols(false)
            }} />
          <Button className="learning-study-space" disabled={loading} onMouseDown={event => event.preventDefault()} onClick={() => type(' ')}>Пробел</Button>
          <Button aria-label="Удалить символ" disabled={loading} onMouseDown={event => event.preventDefault()} onClick={() => type(null)}>⌫</Button>
          <Button type="primary" icon={<CheckOutlined />} disabled={!value.trim()} loading={loading} onClick={() => submit(value)}>Ввод</Button>
        </div>
      </div>
      <div className="learning-study-input-actions">
        <Button disabled={loading} onClick={() => submit('')}>Пропустить</Button>
        <Button type="primary" disabled={!value.trim()} loading={loading} onClick={() => submit(value)}>Проверить</Button>
      </div>
    </>}
  </Flex>
}

