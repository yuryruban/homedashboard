import { cloneElement, useState } from 'react'
import type { ComponentType, ReactElement, ReactNode } from 'react'
import { BarChartOutlined, BookOutlined, CalendarOutlined, ControlOutlined, FilterOutlined, HeartOutlined, SettingOutlined } from '@ant-design/icons'
import { Button, Card, ConfigProvider, Drawer, Dropdown, Flex, Grid, List, Menu, Modal, Table, theme } from 'antd'
import type { ButtonProps, DrawerProps, MenuProps, ModalProps, TableProps, ThemeConfig } from 'antd'
import { Link } from 'react-router-dom'
import { Page } from '../../../packages/ui'
import './layout.css'
import './training.css'

export const root = 'modules/traning/'

const sections = {
  calendar: { title: 'Тренировки', tab: 'Календарь', Icon: CalendarOutlined, description: 'Планируйте, тренируйтесь и отслеживайте прогресс' },
  progress: { title: 'Статистика', tab: 'Прогресс', Icon: BarChartOutlined, description: 'Анализируйте нагрузку и результаты тренировок' },
  exercises: { title: 'Каталог упражнений', tab: 'Упражнения', Icon: ControlOutlined, description: 'Находите упражнения и управляйте своим каталогом' },
  measurements: { title: 'Мои параметры', tab: 'Измерения', Icon: HeartOutlined, description: 'Ведите историю измерений и отслеживайте изменения' },
  templates: { title: 'Шаблоны', tab: 'Шаблоны', Icon: BookOutlined, description: 'Собирайте тренировки для повторного использования' },
  preferences: { title: 'Настройки', tab: 'Настройки', Icon: SettingOutlined, description: 'Настройте календарь, цели, единицы и напоминания' },
}
type Section = keyof typeof sections
const editors = {
  'template-builder': { title: 'Конструктор тренировки', section: 'templates' },
  'exercise-editor': { title: 'Редактор упражнения', section: 'exercises' },
  'exercise-view': { title: 'Упражнение', section: 'exercises' },
} satisfies Record<string, { title: string; section: Section }>
type Editor = keyof typeof editors
const navigation = (Object.keys(sections) as Section[]).filter(section => section !== 'preferences')

const trainingTheme: ThemeConfig = {
  algorithm: theme.darkAlgorithm,
  token: {
    colorPrimary: '#386ff5', colorInfo: '#5597ff', colorBgLayout: '#121725', colorBgContainer: '#1b2234',
    colorBgElevated: '#20293c', colorBorder: '#37435d', colorBorderSecondary: '#2e384f',
    colorText: '#f5f7ff', colorTextSecondary: '#b2bed8', colorTextDescription: '#a7b4d0',
    colorTextPlaceholder: '#8492b0', borderRadius: 12,
  },
  components: { Segmented: { itemSelectedBg: '#386ff5', itemSelectedColor: '#fff' } },
}

export function trainingRoute(Route: ComponentType) {
  return function TrainingRoute() {
    return <ConfigProvider theme={trainingTheme}><Route /></ConfigProvider>
  }
}

export function TrainingLayout({ route, actions, children, overlays }: {
  route: Section | Editor; actions?: ReactNode; children: ReactNode; overlays?: ReactNode
}) {
  const editor = route in editors ? editors[route as Editor] : undefined
  const section: Section = editor?.section ?? route as Section
  const { title, description, Icon } = sections[section]
  const Mark = section === 'calendar' ? ControlOutlined : Icon
  const settings = section === 'preferences'
  return <div className="training-layout" data-training-route={route}>
    <Page title={editor?.title ?? title} description={editor ? undefined : description}
      titleIcon={<span aria-hidden="true" className="training-brand"><Mark /></span>}
      actions={<>{actions}<Link className="training-settings" to={'/' + root + 'preferences'} aria-label="Настройки тренировок"
        aria-current={settings ? 'page' : undefined}><SettingOutlined aria-hidden="true" /></Link></>}>
      <div className={'traning training-content' + (route === 'calendar' ? ' training-calendar' : '')}>
        <nav className="training-tabs" aria-label="Разделы тренировок">
          {navigation.map(key => {
            const { Icon, tab } = sections[key]
            return <Link key={key} to={'/' + root + key} aria-current={key === section ? editor ? 'location' : 'page' : undefined}>
              <Icon aria-hidden="true" /><span>{tab}</span>
            </Link>
          })}
        </nav>
        {children}
      </div>
    </Page>
    {overlays}
  </div>
}

export function TrainingDrawer({ size = 'min(650px, 100vw)', mobileSize = 'min(88dvh, 760px)', rootClassName, ...props }: DrawerProps & {
  mobileSize?: DrawerProps['size']
}) {
  const desktop = Grid.useBreakpoint().md
  return <Drawer {...props} rootClassName={['training-panel', rootClassName].filter(Boolean).join(' ')}
    placement={desktop ? 'right' : 'bottom'} size={desktop ? size : mobileSize} />
}

export function TrainingDialog({ mobile = true, children, ...props }: Omit<ModalProps, 'onCancel'> & { mobile?: boolean; onCancel: () => void }) {
  const desktop = Grid.useBreakpoint().md
  if (desktop || !mobile) return <Modal {...props} className={['training-dialog', props.className].filter(Boolean).join(' ')}>{children}</Modal>
  const { open, title, footer, onCancel, onOk, okText = 'Сохранить', cancelText = 'Отмена', okButtonProps, confirmLoading } = props
  const actions = footer === null ? null : <Flex wrap justify="end" gap={8}>
    <Button onClick={onCancel}>{cancelText}</Button><Button {...okButtonProps} type="primary" loading={confirmLoading} onClick={onOk}>{okText}</Button>
  </Flex>
  return <TrainingDrawer open={open} title={title} onClose={onCancel} mobileSize={footer === null ? 'min(72dvh, 560px)' : undefined}
    footer={actions}>{children}</TrainingDrawer>
}

export function TrainingMenu({ label, menu, children }: { label: string; menu: MenuProps; children: ReactElement<ButtonProps> }) {
  const desktop = Grid.useBreakpoint().md
  const [open, setOpen] = useState(false)
  if (desktop) return <Dropdown trigger={['click']} menu={menu}>{children}</Dropdown>
  return <>
    {cloneElement(children, { 'aria-haspopup': 'dialog', 'aria-expanded': open, onClick: event => {
      children.props.onClick?.(event)
      setOpen(true)
    } })}
    {open && <TrainingDrawer open title={label} onClose={() => setOpen(false)} mobileSize="min(72dvh, 560px)">
      <Menu {...menu} selectable={false} onClick={event => { setOpen(false); menu.onClick?.(event) }} />
    </TrainingDrawer>}
  </>
}

export function TrainingToolbar({ children, sticky }: { children: ReactNode; sticky?: boolean }) {
  return <div className="training-toolbar" data-sticky={sticky || undefined}>{children}</div>
}

export function TrainingFilters({ children, filters, active = 0 }: { children: ReactNode; filters: ReactNode; active?: number }) {
  const desktop = Grid.useBreakpoint().md
  const [open, setOpen] = useState(false)
  return <Card size="small" className="training-filters-card">
    <TrainingToolbar>
      {children}
      {desktop ? filters : <Button icon={<FilterOutlined aria-hidden="true" />} onClick={() => setOpen(true)}>Фильтры{active ? ' · ' + active : ''}</Button>}
    </TrainingToolbar>
    {!desktop && open && <TrainingDrawer open title="Фильтры" onClose={() => setOpen(false)}
      footer={<Button type="primary" block onClick={() => setOpen(false)}>Показать результаты</Button>}>
      <div className="training-filter-stack">{filters}</div>
    </TrainingDrawer>}
  </Card>
}

export function TrainingHistory<Row extends object>({ rows, rowKey, columns, mobileCard, tableWidth, label }: {
  rows: Row[]; rowKey: (row: Row) => string; columns: TableProps<Row>['columns'];
  mobileCard: (row: Row) => ReactNode; tableWidth: number; label: string
}) {
  const desktop = Grid.useBreakpoint().md
  const [page, setPage] = useState(1)
  const pageSize = 12
  const pagination = { pageSize, current: Math.min(page, Math.max(1, Math.ceil(rows.length / pageSize))),
    onChange: setPage, hideOnSinglePage: true, showSizeChanger: false }
  return <section aria-label={label} className="training-history">
    {desktop ? <Table<Row> size="small" rowKey={rowKey} columns={columns} dataSource={rows} pagination={pagination} scroll={{ x: tableWidth }} /> :
      <List<Row> className="training-history-mobile" rowKey={rowKey} dataSource={rows} pagination={pagination}
        renderItem={row => <List.Item><Card size="small">{mobileCard(row)}</Card></List.Item>} />}
  </section>
}
