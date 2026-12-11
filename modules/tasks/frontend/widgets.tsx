import { useState } from 'react'
import { Button, Flex, Form, Input, List, Statistic, Typography } from 'antd'
import { PlusOutlined } from '@ant-design/icons'
import { useQuery } from '@tanstack/react-query'
import { Link } from 'react-router-dom'
import { EmptyState, Failure, Loading } from '../../../packages/ui'
import { useRuntime } from '../../../packages/ui/runtime'
import type { TaskCreate, TaskPage } from '../contracts'
import { fromLocal } from '../dates'
import { cache, endpoint, taskPath, usePreferences, useStatistics, useTaskMutation } from './api'
import { dateLabel } from './labels'

export function QuickAdd({ context, focus = false, schedule, onSaved }: {
  context?: Omit<TaskCreate, 'title'>; focus?: boolean
  schedule?: { date: string; timeZone: string; dateOnlyZone: string }; onSaved?: () => void
}) {
  const [title, setTitle] = useState('')
  const add = useTaskMutation()
  const submit = (input: TaskCreate) => {
    if (input.title.trim() && !add.isPending) {
      add.mutate({ kind: 'create', input }, { onSuccess: () => { setTitle(''); onSaved?.() } })
    }
  }
  if (schedule) return <Form layout="vertical" initialValues={{ date: schedule.date }}
    onFinish={({ title, date, time }: { title: string; date: string; time?: string }) =>
      submit({ ...context, title, dueAt: fromLocal(date + 'T' + (time || '00:00'),
        time ? schedule.timeZone : schedule.dateOnlyZone).toISOString(), allDay: !time })}>
    <Form.Item name="title" label="Название" rules={[{ required: true, whitespace: true, message: 'Введите название' }]}>
      <Input autoFocus={focus} maxLength={180} />
    </Form.Item>
    <Form.Item name="date" label="Дата" rules={[{ required: true, message: 'Выберите дату' }]}><Input type="date" /></Form.Item>
    <Form.Item name="time" label="Время"><Input type="time" /></Form.Item>
    <Button type="primary" htmlType="submit" loading={add.isPending} block>Создать задачу</Button>
  </Form>
  return <Flex gap={8}>
    <Input placeholder="Название задачи" autoFocus={focus} autoComplete="off" maxLength={180} aria-label="Название задачи"
      value={title} disabled={add.isPending} onChange={event => setTitle(event.target.value)}
      onPressEnter={event => { event.preventDefault(); submit({ ...context, title }) }} />
    <Button type="primary" icon={<PlusOutlined />} loading={add.isPending} onClick={() => submit({ ...context, title })} disabled={!title.trim()}>Добавить</Button>
  </Flex>
}

function TaskWidget({ view }: { view: 'today' | 'overdue' | 'upcoming' }) {
  const runtime = useRuntime()
  const prefs = usePreferences()
  const complete = useTaskMutation()
  const result = useQuery({
    queryKey: [...cache, 'widget', view],
    queryFn: () => runtime.request<TaskPage>(`${endpoint}?view=${view}&sort=due&limit=5`), refetchInterval: 30000,
  })
  if (result.isPending || prefs.isPending) return <Loading />
  if (result.error || prefs.error) return <Failure error={result.error ?? prefs.error}
    retry={() => { void result.refetch(); void prefs.refetch() }} />
  if (!result.data.tasks.length) return <EmptyState text="Задач нет" />
  return <List size="small" dataSource={result.data.tasks} renderItem={task => {
    const date = task.dueAt ?? task.startAt
    return <List.Item>
      <Flex gap={8} align="center" style={{ width: '100%', minWidth: 0 }}>
        <Button size="small" shape="circle" disabled={task.statusId === 'done' || task.statusId === 'cancelled' || complete.isPending}
          aria-label={`Завершить ${task.title}`} onClick={() => complete.mutate({ kind: 'complete', id: task.id })}>✓</Button>
        <Link to={`${taskPath}?task=${task.id}`} style={{ flex: 1, minWidth: 0, overflowWrap: 'anywhere' }}>{task.title}</Link>
        {date && <Typography.Text type="secondary">{dateLabel(date, prefs.data.timeZone)}</Typography.Text>}
      </Flex>
    </List.Item>
  }} />
}

export const TodayWidget = () => <TaskWidget view="today" />
export const OverdueWidget = () => <TaskWidget view="overdue" />
export const UpcomingWidget = () => <TaskWidget view="upcoming" />
export const QuickAddWidget = () => <QuickAdd />

export function StatisticsWidget() {
  const result = useStatistics()
  if (result.isPending) return <Loading />
  if (result.error) return <Failure error={result.error} retry={() => void result.refetch()} />
  return <Flex justify="space-between" gap={12} wrap>
    <Statistic title="Сегодня" value={result.data.day} />
    <Statistic title="За неделю" value={result.data.week} />
    <Statistic title="За месяц" value={result.data.month} />
  </Flex>
}
