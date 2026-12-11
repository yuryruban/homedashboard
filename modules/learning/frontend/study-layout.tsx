import type { CSSProperties, ReactNode } from 'react'
import { AppstoreOutlined, CalendarOutlined, CheckOutlined, ClockCircleOutlined, CloseCircleOutlined,
  BulbOutlined, ReloadOutlined } from '@ant-design/icons'
import { Card, Progress, Tag, Typography, theme } from 'antd'
import { Link } from 'react-router-dom'
import { listLabels, stages } from '../contracts'
import type { DeckDetail, Target } from '../contracts'
import { deckRoute } from './api'

export const exerciseNames = ['Выбор определения', 'Выбор термина', 'Ввод термина']
export const exerciseLabels = ['Выберите определение', 'Выберите термин', 'Введите термин']

export function StudyLayout({ deck, name, title, children }: {
  deck: string; name?: string; title: string; children: ReactNode
}) {
  const { token } = theme.useToken()
  const style = {
    '--study-panel': token.colorBgContainer, '--study-border': token.colorBorder,
    '--study-fill': token.colorFillSecondary, '--study-text': token.colorTextSecondary,
    '--study-blue': token.colorPrimary, '--study-green': token.colorSuccess, '--study-red': token.colorError,
  } as CSSProperties
  return <section className="page learning-study-page" style={style}>
    <nav aria-label="Путь к набору" className="learning-detail-breadcrumb">
      <Link to="/modules/learning/decks">Обучение</Link><span aria-hidden>›</span>
      <Link to={deckRoute(deck)}>{name ?? 'Набор'}</Link><span aria-hidden>›</span>
      <span aria-current="page">{title}</span>
    </nav>
    <header className="page-heading"><Typography.Title level={1}>{title}</Typography.Title></header>
    {children}
  </section>
}

export function SessionCategory({ target }: { target: Target | null }) {
  const label = !target ? 'Запоминание' : target.kind === 'list' ? listLabels[target.list]
    : target.kind === 'stage' ? stages[target.stage - 1] : target.kind === 'date' ? 'Повторения на ' + target.day : 'Выбранные карточки'
  return <Tag color="gold">{label}</Tag>
}

export function StudyMetric({ title, value, icon }: { title: string; value: ReactNode; icon?: ReactNode }) {
  return <div className="learning-study-metric">
    {icon && <span aria-hidden className="learning-study-metric-icon">{icon}</span>}
    <div><small>{title}</small><strong>{value}</strong></div>
  </div>
}

export function StudySteps({ exercise }: { exercise: number }) {
  return <ol aria-label="Этапы запоминания" className="learning-study-steps">
    {exerciseNames.map((name, index) => <li key={name} aria-current={exercise === index + 1 ? 'step' : undefined}
      data-complete={exercise > index + 1}>
      <span>{exercise > index + 1 ? <CheckOutlined aria-label="Пройдено" /> : index + 1}</span>
      <strong>{name}</strong>
    </li>)}
  </ol>
}

export function SessionPanel({ count, done, errors, retries }: {
  count: number; done: number; errors?: number; retries?: number
}) {
  return <Card className="learning-study-panel" title="Сессия">
    <div className="learning-study-session">
      <ul>
        <li><AppstoreOutlined /> <span>Карточек в сессии <strong>{count}</strong></span></li>
        {errors !== undefined && <li><CloseCircleOutlined className="learning-study-error" /> <span>Ошибок <strong>{errors}</strong></span></li>}
        {retries !== undefined && <li><ReloadOutlined /> <span>К повтору после ошибок <strong>{retries}</strong></span></li>}
        {errors === undefined && <li><CheckOutlined /> <span>Просмотрено <strong>{done}</strong></span></li>}
      </ul>
      <Progress type="circle" percent={count ? Math.round(done / count * 100) : 0} size={96}
        aria-label={'Пройдено ' + done + ' из ' + count}
        format={percent => <span className="learning-study-circle"><strong>{percent}%</strong><small>{done} из {count}</small></span>} />
    </div>
  </Card>
}

export function FocusPanel({ deck, typing }: { deck?: DeckDetail; typing?: boolean }) {
  return <Card className="learning-study-panel">
    {typing && <div className="learning-study-tip">
      <Typography.Title level={4}><BulbOutlined /> Подсказка</Typography.Title>
      <Typography.Paragraph>Сверяйте написание. Важны каждая буква и порядок букв.</Typography.Paragraph>
    </div>}
    <Typography.Title level={4}>Фокус сегодня</Typography.Title>
    <ul className="learning-study-focus">
      <li><CalendarOutlined className="learning-study-error" /> <span>Просроченные <strong>{deck?.overdueCount ?? '—'}</strong></span></li>
      <li><CalendarOutlined /> <span>Сегодня <strong>{deck?.todayCount ?? '—'}</strong></span></li>
      <li><ClockCircleOutlined /> <span>Завтра <strong>{deck?.tomorrowCount ?? '—'}</strong></span></li>
    </ul>
  </Card>
}
