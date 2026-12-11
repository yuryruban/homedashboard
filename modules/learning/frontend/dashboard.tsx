import { useState } from 'react'
import { Button, Form, Input, Segmented, Select } from 'antd'
import { Failure, Loading } from '../../../packages/ui'
import { DashboardDialog } from '../../../packages/ui/DashboardDialog'
import { useRuntime } from '../../../packages/ui/runtime'
import type { DashboardEvent, DashboardExtension, DashboardFormProps, Runtime } from '../../../packages/ui/runtime'
import type { LearningCalendar, StudyResponse, Target } from '../contracts'
import { browserZone, deckRoute, path, sessionRoute, studyRoute, useChange, useDecks } from './api'
import { calendarDay } from '../../../packages/sdk/calendar'

async function start(runtime: Runtime, deck: string, target: Target, planId?: string) {
  const result = await runtime.request<StudyResponse>(`${path}/${deck}/study`, 'POST',
    { mode: 'memory', zone: browserZone, target, planId })
  return sessionRoute(deck, result.session.id)
}

function QuickStudy({ date, close, navigate }: DashboardFormProps) {
  const runtime = useRuntime()
  const decks = useDecks()
  const [mode, setMode] = useState<'now' | 'plan'>(date === calendarDay(new Date(), browserZone) ? 'now' : 'plan')
  const begin = useChange(async ({ deckId, day }: { deckId: string; day: string }) => {
    if (mode === 'plan') {
      await runtime.request('modules/learning/plans', 'POST', { deckId, day })
      return
    }
    const deck = decks.data?.find(item => item.id === deckId)
    return deck?.activeSession ? sessionRoute(deckId, deck.activeSession)
      : start(runtime, deckId, { kind: 'list', list: deck?.dueCount ? 'due' : 'all' })
  }, route => { close(); if (route) navigate(route) })
  return <DashboardDialog title="Обучение" close={close} busy={begin.isPending}>
    {decks.error ? <Failure error={decks.error} retry={() => void decks.refetch()} /> : !decks.data ? <Loading /> :
      <Form layout="vertical" initialValues={{ day: date }} onFinish={value => begin.mutate(value)}>
        <Form.Item><Segmented<'now' | 'plan'> block value={mode} disabled={begin.isPending} onChange={setMode}
          options={[{ value: 'now', label: 'Начать сейчас' }, { value: 'plan', label: 'Запланировать' }]} /></Form.Item>
        <Form.Item name="deckId" label="Набор карточек" rules={[{ required: true, message: 'Выберите набор' }]}>
          <Select options={decks.data.filter(deck => deck.cardCount).map(deck => ({ value: deck.id, label: deck.title }))} />
        </Form.Item>
        {mode === 'plan' && <Form.Item name="day" label="Дата" rules={[{ required: true, message: 'Выберите дату' }]}><Input type="date" /></Form.Item>}
        {begin.error && <Failure error={begin.error} />}
        <Button type="primary" block htmlType="submit" loading={begin.isPending}>{mode === 'plan' ? 'Запланировать' : 'Начать'}</Button>
      </Form>}
  </DashboardDialog>
}

const deckAndPlan = (event: DashboardEvent) => event.id.split(':')
const overdueTarget = { kind: 'list', list: 'overdue' } as const
export const learningDashboard: DashboardExtension = {
  color: '#ac73e8',
  order: 30,
  quick: { label: 'Обучение', Form: QuickStudy },
  commands: {
    repeat: { label: 'Повторить карточки', icon: 'play', run: (runtime, event) =>
      start(runtime, deckAndPlan(event)[0], { kind: 'date', day: event.date }) },
    overdue: { label: 'Повторить просроченные карточки', icon: 'play', run: (runtime, event) =>
      start(runtime, deckAndPlan(event)[0], overdueTarget) },
    plan: { label: 'Начать занятие', icon: 'play', run: (runtime, event) => {
      const [deck, id] = deckAndPlan(event)
      return start(runtime, deck, { kind: 'list', list: 'all' }, id)
    } },
  },
  async load(runtime, { from, to, timeZone }) {
    const data = await runtime.request<LearningCalendar>('modules/learning/calendar?' + new URLSearchParams({ from, to, zone: timeZone }))
    const plans: DashboardEvent[] = data.plans.map(plan => ({
      id: plan.deckId + ':' + plan.id, title: plan.title, date: plan.day, detail: 'Занятие по карточкам',
      completed: Boolean(plan.sessionId), primary: plan.sessionId ? undefined : 'plan',
      openWithPrimary: true,
      route: plan.sessionId ? sessionRoute(plan.deckId, plan.sessionId) : deckRoute(plan.deckId),
    }))
    const today = plans.filter(plan => plan.date === data.today)
    const completed: DashboardEvent[] = data.completedRepeats.map(row => ({
      id: row.deckId + ':repeat:' + row.day, title: row.title, date: row.day, detail: 'Повторение завершено',
      completed: true, route: sessionRoute(row.deckId, row.sessionId),
    }))
    const pendingToday = data.repeats.filter(row => row.day === data.today).length
    const completedToday = completed.filter(row => row.date === data.today).length
    return {
      events: [...data.repeats.map(row => ({
        id: row.deckId + ':repeat:' + row.day, title: row.title, date: row.day, detail: `К повторению · ${row.count} карт.`,
        primary: 'repeat', openWithPrimary: true, route: studyRoute(row.deckId, 'memory', { kind: 'date', day: row.day }),
      })), ...plans, ...completed].filter(event => event.date >= from && event.date <= to),
      attention: [...data.overdue.map(row => ({
        id: row.deckId + ':overdue', title: row.title, date: data.today, detail: `Просрочено · ${row.count} карт.`,
        primary: 'overdue', openWithPrimary: true, route: studyRoute(row.deckId, 'memory', overdueTarget),
      })), ...plans.filter(plan => plan.date < data.today && !plan.completed)],
      progress: [{ label: 'Повторено карточек', done: data.reviewed }],
      plan: { done: today.filter(plan => plan.completed).length + completedToday, total: today.length + completedToday + pendingToday },
    }
  },
}
