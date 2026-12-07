import { useState } from 'react'
import { Button, Flex, Input, List, Statistic, Typography } from 'antd'
import { PlusOutlined } from '@ant-design/icons'
import { useQuery } from '@tanstack/react-query'
import { Link } from 'react-router-dom'
import { EmptyState, Failure, Loading } from '../../../packages/ui'
import { useRuntime } from '../../../packages/ui/runtime'
import type { TaskCreate, TaskPage } from '../contracts'
import { cache, endpoint, taskPath, usePreferences, useStatistics, useTaskMutation } from './api'
import { dateLabel } from './labels'

export function QuickAdd({ context, focus = false }: { context?: Omit<TaskCreate, 'title'>; focus?: boolean }) {
  const [title, setTitle] = useState('')
  const add = useTaskMutation()
  const submit = () => {
    if (title.trim() && !add.isPending) {
      add.mutate({ kind: 'create', input: { ...context, title } }, { onSuccess: () => setTitle('') })
    }
  }
  return <Flex gap={8}>
    <Input placeholder="Название задачи" autoFocus={focus} autoComplete="off" maxLength={180} aria-label="Название задачи"
      value={title} disabled={add.isPending} onChange={event => setTitle(event.target.value)}
      onPressEnter={event => { event.preventDefault(); submit() }} />
    <Button type="primary" icon={<PlusOutlined />} loading={add.isPending} onClick={submit} disabled={!title.trim()}>Добавить</Button>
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
