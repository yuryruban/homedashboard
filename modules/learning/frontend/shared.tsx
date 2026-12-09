import { App, Button, Card, Flex, Statistic, Tag } from 'antd'
import { Link, useNavigate } from 'react-router-dom'
import { useRuntime } from '../../../packages/ui/runtime'
import type { LearningCard, ListName, StudyResponse, Target } from '../contracts'
import { browserZone, deckRoute, path, sessionRoute, studyRoute, useChange } from './api'

export function useQuickStudy(deck: string) {
  const runtime = useRuntime()
  const navigate = useNavigate()
  const { message } = App.useApp()
  const start = useChange((list: ListName) => runtime.request<Extract<StudyResponse, { mode: 'memory' }>>(
    path + '/' + deck + '/study', 'POST',
    { mode: 'memory', target: { kind: 'list', list }, zone: browserZone, replaceActive: true },
  ), result => navigate(sessionRoute(deck, result.session.id)))

  return (list: ListName, count: number) => ({
    disabled: !count || start.isPending,
    loading: start.isPending && start.variables === list,
    onClick: () => start.mutate(list, { onError: error => message.error(error.message) }),
  })
}

export function StudyActions({ deck, target, disabled }: { deck: string; target: Target; disabled?: boolean }) {
  const navigate = useNavigate()
  function action(mode: 'flash' | 'memory') {
    if (disabled) return {}
    const url = studyRoute(deck, mode, target)
    return target.kind === 'selection' ? { onClick: () => navigate(url, { state: { target } }) } : { href: url }
  }
  return <Flex gap={8} wrap>
    <Button type="primary" disabled={disabled} {...action('memory')}>Запоминание</Button>
    <Button disabled={disabled} {...action('flash')}>Карточки</Button>
  </Flex>
}
export function deckBack(id: string) { return <Link to={deckRoute(id)}>К набору</Link> }

export function Metrics({ items }: { items: { label: string; value: string | number }[] }) {
  return <div className="learning-metrics">
    {items.map(({ label, value }) => <Card key={label} size="small"><Statistic title={label} value={value} /></Card>)}
  </div>
}

export function DueTag({ card, today }: { card: LearningCard; today: string }) {
  if (!card.dueDay || card.dueDay > today) return null
  return card.dueDay === today ? <Tag color="gold">Сегодня</Tag> : <Tag color="red">Просрочено</Tag>
}
