import { Component, Suspense, lazy, useMemo, useState } from 'react'
import type { ErrorInfo, ReactNode } from 'react'
import { App, Button, Card, Flex, Modal, Space, Switch, Tag, Typography } from 'antd'
import { ArrowRightOutlined, ControlOutlined } from '@ant-design/icons'
import { Link, useParams } from 'react-router-dom'
import { EmptyState, Failure, Icon, Loading, Missing, Page } from '../../../packages/ui'
import { extensionPath } from '../../../packages/sdk/identity'
import type { Extension } from '../../../packages/sdk'
import type { WidgetPreference } from '../../../packages/sdk/system'
import { moduleFrontends } from '../../../core/generated/frontend'
import type { Catalog } from './api'
import { usePreference } from './preferences'
import { Sortable } from './Sortable'

export const loaders: Record<string, (() => Promise<{ frontend: import('../../../packages/ui/runtime').ModuleFrontend }>) | undefined> = moduleFrontends

export class Boundary extends Component<{ children: ReactNode }, { failed: boolean }> {
  state = { failed: false }
  static getDerivedStateFromError() { return { failed: true } }
  componentDidCatch(_error: Error, _info: ErrorInfo) { /* Avoid logging user content. */ }
  render() { return this.state.failed ? <Failure error={new Error('Не удалось открыть раздел. Обновите страницу')} retry={() => window.location.reload()} /> : this.props.children }
}
function Feature({ module, name, type }: { module: string; name: string; type: 'routes' | 'widgets' }) {
  const View = useMemo(() => lazy(async () => {
    const bundle = await loaders[module]?.()
    return { default: bundle?.frontend[type][name] ?? Missing }
  }), [module, name, type])
  return <Boundary key={`${module}:${name}`}><Suspense fallback={<Loading />}><View /></Suspense></Boundary>
}
export function ModuleRoute({ catalog }: { catalog: Catalog }) {
  const { module, route } = useParams()
  const found = catalog.modules.find(item => item.id === module && item.enabled && route && item.routes.includes(route))
  return found && route ? <Feature module={found.id} name={route} type="routes" /> : <Missing />
}
function Widget({ entry }: { entry: Extension }) {
  return <Card className="widget" title={<Space><span className="feature-icon"><Icon name={entry.icon} /></span>{entry.label}</Space>}
    extra={entry.route && <Link className="card-link" to={extensionPath(entry.module, entry.route)}>Открыть <ArrowRightOutlined /></Link>}>
    <Feature module={entry.module} name={entry.id} type="widgets" />
  </Card>
}
export function Widgets({ catalog }: { catalog: Catalog }) {
  const stored = usePreference<WidgetPreference[]>('widgets')
  const [draft, setDraft] = useState<WidgetPreference[] | null>(null)
  const { message } = App.useApp()
  const installed = new Map(catalog.installed.filter(entry => entry.kind === 'widget').map(entry => [entry.key, entry]))
  const active = new Map(catalog.extensions.filter(entry => entry.kind === 'widget').map(entry => [entry.key, entry]))
  const previous = (stored.data?.value ?? []).filter(item => installed.has(item.key))
  const configured = new Set(previous.map(item => item.key))
  const baseline = [...previous, ...Array.from(installed.keys()).filter(key => !configured.has(key)).map(key => ({ key, visible: true }))]
  const widgets = baseline.filter(item => item.visible && active.has(item.key))
  return <Page title="Виджеты"
    actions={<Button icon={<ControlOutlined />} disabled={!installed.size || !stored.data} onClick={() => { stored.save.reset(); setDraft(baseline) }}>Настроить виджеты</Button>}>
    {stored.isPending ? <Loading /> : stored.error ? <Failure error={stored.error} retry={() => void stored.refetch()} />
      : widgets.length ? <div className="widget-grid">{widgets.map(item => <Widget key={item.key} entry={active.get(item.key)!} />)}</div>
      : <EmptyState text="Нет видимых виджетов" action={installed.size ? <Button onClick={() => setDraft(baseline)}>Настроить</Button>
        : <Link to="/settings">Управление модулями</Link>} />}
    <Modal open={draft !== null} title="Настроить виджеты" onCancel={() => setDraft(null)} okText="Сохранить"
      confirmLoading={stored.save.isPending} onOk={async () => {
        if (!draft) return
        try { await stored.save.mutateAsync(draft); setDraft(null); message.success('Виджеты сохранены') }
        catch { /* the mutation displays its error */ }
      }}>
      {stored.save.error && <Failure error={stored.save.error} retry={() => { setDraft(null); void stored.refetch() }} />}
      {draft && <Sortable items={draft} identify={item => item.key} move={setDraft} render={item =>
        <Flex align="center" gap={8} justify="space-between">
          <Space wrap>{installed.get(item.key)?.label ?? item.key}{!active.has(item.key) && <Tag>Модуль отключён</Tag>}</Space>
          <Switch checked={item.visible} aria-label={`Показывать ${installed.get(item.key)?.label}`}
            onChange={visible => setDraft(draft.map(row => row.key === item.key ? { ...row, visible } : row))} />
        </Flex>} />}
    </Modal>
  </Page>
}
