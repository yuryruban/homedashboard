import { useState } from 'react'
import { App, Button, Card, Descriptions, Flex, Form, Input, List, Modal, Popconfirm, Segmented, Select, Space, Switch, Tabs, Tag, Typography } from 'antd'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Link } from 'react-router-dom'
import { DeleteOutlined, EditOutlined, FolderAddOutlined, PlusOutlined, ReloadOutlined } from '@ant-design/icons'
import { EmptyState, Failure, Icon, Loading, Page } from '../../../packages/ui'
import { extensionPath, icons } from '../../../packages/sdk/identity'
import type { MenuItem } from '../../../packages/sdk/system'
import { request } from './api'
import type { Catalog } from './api'
import { usePreference } from './preferences'
import { Sortable } from './Sortable'

const iconOptions = icons.map(icon => ({ value: icon, label: <Icon name={icon} /> }))
const newItem: MenuItem = {
  id: '', kind: 'module', label: '', parent: null, target: '', icon: 'notes', visible: true, desktop: true, mobile: true,
}

function MenuEditor({ catalog }: { catalog: Catalog }) {
  const stored = usePreference<MenuItem[]>('menu')
  const [draft, setDraft] = useState<MenuItem[] | null>(null)
  const [editing, setEditing] = useState<MenuItem | null>(null)
  const [form] = Form.useForm<MenuItem>()
  const kind = Form.useWatch('kind', form)
  const items = draft ?? stored.data?.value ?? []
  const active = new Set(catalog.extensions.map(entry => entry.key))
  const config = catalog.installed.filter(entry => entry.kind === 'menu')
  const { message } = App.useApp()
  const descendants = (id: string) => {
    const ids = new Set([id])
    for (let count = 0; count < items.length; count++) {
      const size = ids.size
      items.forEach(item => { if (item.parent && ids.has(item.parent)) ids.add(item.id) })
      if (size === ids.size) break
    }
    return ids
  }
  const begin = (item: MenuItem) => {
    setEditing(item)
    form.setFieldsValue(item)
  }
  const commit = async (value: MenuItem[] | null) => {
    try {
      await stored.save.mutateAsync(value)
      setDraft(null)
      message.success('Меню сохранено')
    } catch { /* the mutation displays its error */ }
  }
  const rows = (parent: string | null) => <Sortable items={items.filter(item => item.parent === parent)}
    identify={item => item.id} move={sorted => {
      let i = 0
      setDraft(items.map(item => item.parent === parent ? sorted[i++] : item))
    }} render={item => <>
      <Flex gap={10} align="center" justify="space-between" wrap>
        <Space wrap><Icon name={item.icon} /><Typography.Text strong>{item.label}</Typography.Text>
          {!item.visible && <Tag>Скрыт</Tag>}
          {item.kind === 'module' && !active.has(item.target) && <Tag>Модуль недоступен</Tag>}
          {!item.desktop && <Tag>Без Desktop</Tag>}
          {!item.mobile && <Tag>Без Mobile</Tag>}
        </Space>
        <Space>
          <Button type="text" icon={<EditOutlined />} aria-label={`Изменить ${item.label}`} onClick={() => begin(item)} />
          <Popconfirm title="Удалить пункт и все вложенные пункты?" onConfirm={() => {
            const remove = descendants(item.id)
            setDraft(items.filter(row => !remove.has(row.id)))
          }}>
            <Button type="text" danger icon={<DeleteOutlined />} aria-label={`Удалить ${item.label}`} />
          </Popconfirm>
        </Space>
      </Flex>
      {item.kind === 'group' && rows(item.id)}
    </>} />

  if (stored.isPending) return <Loading />
  if (stored.error) return <Failure error={stored.error} retry={() => void stored.refetch()} />
  return <Card>
    <Flex className="settings-actions" gap={8} wrap>
      <Button icon={<PlusOutlined />} onClick={() => begin(newItem)}>Добавить пункт</Button>
      <Button icon={<FolderAddOutlined />} onClick={() => begin({ ...newItem, kind: 'group', icon: 'folder' })}>Создать группу</Button>
      <Popconfirm title="Восстановить стандартное меню?" onConfirm={() => commit(null)}>
        <Button icon={<ReloadOutlined />} disabled={stored.save.isPending}>Сбросить</Button>
      </Popconfirm>
      <Button type="primary" disabled={!draft} loading={stored.save.isPending} onClick={() => void commit(items)}>Сохранить меню</Button>
      {draft && <Button type="text" onClick={() => { setDraft(null); stored.save.reset(); void stored.refetch() }}>Отменить изменения</Button>}
    </Flex>
    {stored.save.error && <Failure error={stored.save.error} retry={() => { setDraft(null); stored.save.reset(); void stored.refetch() }} />}
    {items.length ? rows(null) : <Typography.Text type="secondary">В меню пока нет пользовательских пунктов.</Typography.Text>}
    <Modal open={!!editing} title={editing?.id ? 'Изменить пункт' : 'Новый пункт'}
      onCancel={() => setEditing(null)} onOk={() => form.submit()} okText="Применить">
      <Form form={form} layout="vertical" onFinish={value => {
        const item = { ...value, id: editing?.id || crypto.randomUUID(), target: value.kind === 'group' ? '' : value.target,
          parent: value.parent || null }
        if (item.kind === 'external') {
          try {
            const url = new URL(item.target)
            if (!['https:', 'http:'].includes(url.protocol) || url.username || url.password) throw new Error()
          } catch { form.setFields([{ name: 'target', errors: ['Введите ссылку HTTP или HTTPS'] }]); return }
        }
        setDraft(editing?.id ? items.map(row => row.id === editing.id ? item : row) : [...items, item])
        setEditing(null)
      }}>
        <Form.Item label="Тип" name="kind">
          <Select disabled={!!editing?.id} options={[{ value: 'module', label: 'Модуль' }, { value: 'group', label: 'Группа' }, { value: 'external', label: 'Внешняя ссылка' }]}
            onChange={value => form.setFieldsValue({ target: '', icon: value === 'group' ? 'folder' : value === 'external' ? 'link' : 'notes' })} />
        </Form.Item>
        {kind === 'module' && <Form.Item label="Раздел модуля" name="target" rules={[{ required: true }]}>
          <Select options={[...config.map(entry => ({ value: entry.key, label: entry.label })),
            ...(editing?.target && !config.some(entry => entry.key === editing.target) && editing.kind === 'module'
              ? [{ value: editing.target, label: editing.target }] : [])]}
            onChange={key => {
              const entry = config.find(value => value.key === key)
              if (entry) form.setFieldsValue({ label: entry.label, icon: entry.icon })
            }} />
        </Form.Item>}
        {kind === 'external' && <Form.Item label="URL" name="target" rules={[{ required: true }]}><Input maxLength={2048} placeholder="https://…" /></Form.Item>}
        <Form.Item label="Название" name="label" rules={[{ required: true, whitespace: true }]}><Input maxLength={80} /></Form.Item>
        <Form.Item label="Иконка" name="icon"><Select options={iconOptions} /></Form.Item>
        <Form.Item label="Родительская группа" name="parent">
          <Select allowClear placeholder="Верхний уровень" options={items.filter(item => item.kind === 'group' && !descendants(editing?.id ?? '').has(item.id))
            .map(item => ({ value: item.id, label: item.label }))} />
        </Form.Item>
        <Flex gap={16} wrap>
          <Form.Item name="visible" label="В меню" valuePropName="checked"><Switch /></Form.Item>
          <Form.Item name="desktop" label="Desktop" valuePropName="checked"><Switch /></Form.Item>
          <Form.Item name="mobile" label="Mobile" valuePropName="checked"><Switch /></Form.Item>
        </Flex>
      </Form>
    </Modal>
  </Card>
}

function Modules({ catalog }: { catalog: Catalog }) {
  const client = useQueryClient()
  const mutation = useMutation({
    mutationFn: ({ id, enabled }: { id: string; enabled: boolean }) =>
      request<Catalog>(`system/modules/${id}`, 'PUT', { enabled }),
    onSuccess: (updated, { id }) => {
      client.setQueryData(['catalog'], updated)
      client.removeQueries({ queryKey: ['module', id] })
    },
  })
  if (!catalog.modules.length) return <EmptyState text="Функциональные модули не установлены" />
  return <Card>
    {mutation.error && <Failure error={mutation.error} />}
    <List dataSource={catalog.modules} renderItem={module => <List.Item actions={[
      <Switch key="toggle" aria-label={`Включить ${module.name}`} checked={module.enabled}
        disabled={mutation.isPending} loading={mutation.isPending && mutation.variables.id === module.id}
        onChange={enabled => mutation.mutate({ id: module.id, enabled })} />,
    ]}><List.Item.Meta avatar={<div className="feature-icon"><Icon name={module.icon} /></div>}
      title={<Space wrap>{module.name}<Tag>{module.version}</Tag><Tag color={module.enabled ? 'green' : undefined}>{module.enabled ? 'Активен' : 'Отключён'}</Tag></Space>}
      description={<>
        {module.description}
        {Object.keys(module.requires).length > 0 && <div>Требует: {Object.keys(module.requires).join(', ')}</div>}
      </>} /></List.Item>} />
  </Card>
}
function Appearance({ catalog }: { catalog: Catalog }) {
  const appearance = usePreference<{ theme: 'light' | 'dark' }>('appearance')
  return <Flex vertical gap={16}>
    <Card title="Цветовая тема">
      {appearance.isPending ? <Loading /> : appearance.error ? <Failure error={appearance.error} /> : <>
        <Segmented<'light' | 'dark'> value={appearance.data.value.theme} disabled={appearance.save.isPending}
          options={[{ label: 'Светлая', value: 'light' }, { label: 'Тёмная', value: 'dark' }]}
          onChange={theme => appearance.save.mutate({ theme })} />
        {appearance.save.error && <Failure error={appearance.save.error} retry={() => void appearance.refetch()} />}
      </>}
    </Card>
    {catalog.extensions.some(entry => entry.kind === 'settings') && <Card title="Настройки модулей">
      <List dataSource={catalog.extensions.filter(entry => entry.kind === 'settings')} renderItem={item => (
        <List.Item><Link to={extensionPath(item.module, item.route!)}><Icon name={item.icon} /> {item.label}</Link></List.Item>
      )} />
    </Card>}
  </Flex>
}
interface Status { database: string; pending: number; retries: number; uptime: number }
interface Journal { id: number; action: string; subject: string; createdAt: string }
const events: Record<string, string> = {
  'auth.login': 'Вход', 'auth.logout': 'Выход', 'module.enabled': 'Модуль включён',
  'module.disabled': 'Модуль отключён', 'preference.updated': 'Настройки сохранены',
}
function Diagnostics() {
  const status = useQuery({ queryKey: ['diagnostics'], queryFn: () => request<Status>('system/diagnostics'), refetchInterval: 15000 })
  const journal = useQuery({ queryKey: ['journal'], queryFn: () => request<Journal[]>('system/journal') })
  return <Flex vertical gap={16}>
    <Card title="Состояние системы" extra={<Button type="link" href="/api/system/openapi.json" target="_blank" rel="noopener">OpenAPI</Button>}>
      {status.isPending ? <Loading /> : status.error ? <Failure error={status.error} retry={() => void status.refetch()} />
        : <Descriptions column={{ xs: 1, sm: 2 }} items={[
          { key: 'db', label: 'База данных', children: <Tag color="green">Доступна</Tag> },
          { key: 'up', label: 'Время работы', children: `${status.data.uptime} с` },
          { key: 'pending', label: 'Ожидают доставки', children: status.data.pending },
          { key: 'retry', label: 'Повторная доставка', children: status.data.retries },
        ]} />}
    </Card>
    <Card title="Системный журнал" extra={<Button icon={<ReloadOutlined />} onClick={() => void journal.refetch()}>Обновить</Button>}>
      {journal.isPending ? <Loading /> : journal.error ? <Failure error={journal.error} retry={() => void journal.refetch()} />
        : <List locale={{ emptyText: 'Записей пока нет' }} dataSource={journal.data} renderItem={entry =>
          <List.Item><List.Item.Meta title={events[entry.action] ?? entry.action} description={entry.subject} />
            <Typography.Text type="secondary">{new Date(entry.createdAt).toLocaleString('ru')}</Typography.Text></List.Item>} />}
    </Card>
  </Flex>
}
export function Settings({ catalog }: { catalog: Catalog }) {
  return <Page title="Настройки" description="Модули, навигация и параметры дэшборда.">
    <Tabs defaultActiveKey="modules" items={[
      { key: 'modules', label: 'Модули', children: <Modules catalog={catalog} /> },
      { key: 'menu', label: 'Меню', children: <MenuEditor catalog={catalog} /> },
      { key: 'appearance', label: 'Оформление', children: <Appearance catalog={catalog} /> },
      { key: 'diagnostics', label: 'Диагностика', children: <Diagnostics /> },
    ]} />
  </Page>
}
