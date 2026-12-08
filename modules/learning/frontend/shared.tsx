import { Button, Card, Flex, Statistic, Tag } from 'antd'
import { Link, useNavigate } from 'react-router-dom'
import type { LearningCard, Target } from '../contracts'
import { deckRoute, studyRoute, sessionRoute } from './api'

export function StudyActions({ deck, target, disabled, activeSession }: { deck: string; target: Target; disabled?: boolean; activeSession?: string | null }) {
  const navigate = useNavigate()
  function action(mode: 'flash' | 'memory') {
    if (mode === 'memory' && activeSession) return { href: sessionRoute(deck, activeSession) }
    if (disabled) return {}
    const url = studyRoute(deck, mode, target)
    return target.kind === 'selection' ? { onClick: () => navigate(url, { state: { target } }) } : { href: url }
  }
  return <Flex gap={8} wrap>
    <Button type="primary" disabled={disabled && !activeSession} {...action('memory')}>Запоминание</Button>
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
