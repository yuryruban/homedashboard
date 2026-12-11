import { lazy, Suspense, useEffect, useState } from 'react'
import { App, Button, Drawer, Dropdown, Flex, Grid, Input, Layout, List, Menu, Modal, Typography, theme } from 'antd'
import { CalendarOutlined, HomeOutlined, LogoutOutlined, MenuFoldOutlined, MenuOutlined, MenuUnfoldOutlined,
  PlusOutlined, SearchOutlined, SettingOutlined } from '@ant-design/icons'
import { useMutation, useQuery } from '@tanstack/react-query'
import { Link, Route, Routes, useLocation, useNavigate } from 'react-router-dom'
import type { MenuProps } from 'antd'
import { DesignProvider, Failure, Icon, Loading, Missing } from '../../../packages/ui'
import { extensionPath } from '../../../packages/sdk/identity'
import type { MenuItem } from '../../../packages/sdk/system'
import { defaultDashboard } from '../../../packages/sdk/system'
import type { DashboardPreference } from '../../../packages/sdk/system'
import { clearSession, request } from './api'
import type { Catalog } from './api'
import { usePreference } from './preferences'
import { Boundary, loaders, ModuleRoute } from './dashboard'
import { Overview } from './overview'
import { currentDay, QuickOverlay, useDashboardSources } from './overview-runtime'
import type { QuickRequest } from './overview-runtime'
import { Brand } from './Brand'

const runtime = { request }
const Settings = lazy(() => import('./Settings').then(module => ({ default: module.Settings })))

function Search({ open, close, catalog }: { open: boolean; close: () => void; catalog: Catalog }) {
  const [input, setInput] = useState('')
  const [term, setTerm] = useState('')
  const navigate = useNavigate()
  useEffect(() => {
    const timer = window.setTimeout(() => setTerm(input.trim()), 200)
    return () => clearTimeout(timer)
  }, [input])
  const sources = catalog.extensions.filter(entry => entry.kind === 'search')
  const search = useQuery({
    queryKey: ['search', sources.map(entry => entry.key), term],
    enabled: open && term.length >= 2,
    gcTime: 0,
    queryFn: async () => {
      const results = await Promise.allSettled(sources.map(async entry => {
        const module = await loaders[entry.module]?.()
        const results = await module?.frontend.search?.[entry.id]?.(runtime, term) ?? []
        return results.map(result => ({ ...result, key: `${entry.module}:${result.key}`, url: extensionPath(entry.module, result.route) }))
      }))
      return {
        items: results.flatMap(result => result.status === 'fulfilled' ? result.value : []),
        failed: results.some(result => result.status === 'rejected'),
      }
    },
  })
  const local = [...catalog.extensions.filter(entry => entry.kind === 'menu' && entry.route).map(entry =>
    ({ key: entry.key, label: entry.label, url: extensionPath(entry.module, entry.route!) })),
  { key: 'settings', label: 'Настройки', url: '/settings' }, { key: 'home', label: 'Обзор', url: '/' }]
  const results = term.length >= 2
    ? [...local.filter(entry => entry.label.toLocaleLowerCase('ru').includes(term.toLocaleLowerCase('ru'))), ...(search.data?.items ?? [])] : local
  return <Modal open={open} title="Поиск" footer={null} onCancel={close} afterClose={() => { setInput(''); setTerm('') }}>
    <Input autoFocus value={input} onChange={event => setInput(event.target.value)} prefix={<SearchOutlined />}
      placeholder="Найти раздел или заметку" aria-label="Поисковый запрос" />
    {search.data?.failed && <Typography.Text type="secondary">Часть результатов недоступна.</Typography.Text>}
    <List loading={term.length >= 2 && search.isFetching} dataSource={results}
      locale={{ emptyText: 'Ничего не найдено' }} renderItem={item => <List.Item>
        <Button block type="text" style={{ textAlign: 'left' }} onClick={() => { close(); navigate(item.url) }}>{item.label}</Button>
      </List.Item>} />
  </Modal>
}

export function Shell() {
  const catalog = useQuery({ queryKey: ['catalog'], queryFn: () => request<Catalog>('system/catalog') })
  const menu = usePreference<MenuItem[]>('menu')
  const appearance = usePreference<{ theme: 'light' | 'dark' }>('appearance')
  const overview = usePreference<DashboardPreference>('dashboard')
  const [collapsed, setCollapsed] = useState(false)
  const [drawer, setDrawer] = useState(false)
  const [search, setSearch] = useState(false)
  const [selected, setSelected] = useState<string>()
  const [quick, setQuick] = useState<QuickRequest>()
  const desktop = Grid.useBreakpoint().md ?? false
  const location = useLocation()
  const isOverview = location.pathname === '/'
  const definitions = useDashboardSources(catalog.data, isOverview || Boolean(quick))
  const settings = (overview.save.isPending && overview.save.variables) || overview.data?.value || defaultDashboard()
  const { message } = App.useApp()
  const logout = useMutation({
    mutationFn: () => request('auth/logout', 'POST'),
    onSuccess: clearSession,
    onError: error => message.error(error.message),
  })
  return <DesignProvider dark={appearance.data?.value.theme === 'dark'}><App>
    <ShellLayout desktop={desktop} catalog={catalog.data} menu={menu.data?.value ?? []}
      collapsed={collapsed} drawer={drawer} search={search}
      onCollapse={() => setCollapsed(!collapsed)} onDrawer={setDrawer} onSearch={setSearch}
      onQuick={() => setQuick({ date: isOverview ? selected ?? currentDay() : currentDay() })}
      logout={() => logout.mutate()} loggingOut={logout.isPending}
      label={location.pathname === '/' ? 'Обзор' : location.pathname === '/settings' ? 'Настройки'
        : catalog.data?.modules.find(item => location.pathname.startsWith(`/modules/${item.id}/`))?.name ?? 'Дэшборд'}>
      {catalog.isPending ? <Loading /> : catalog.error ? <Failure error={catalog.error} retry={() => void catalog.refetch()} />
        : <Boundary key={location.pathname}><Routes>
          <Route path="/" element={<Overview catalog={catalog.data} definitions={definitions} settings={settings}
            date={selected} select={setSelected} openQuick={setQuick}
            saving={overview.isPending || overview.save.isPending}
            save={value => { if (overview.data) overview.save.mutate(value) }}
            saveError={overview.save.error ?? overview.error} retrySettings={() => { overview.save.reset(); void overview.refetch() }} />} />
          <Route path="/settings" element={<Suspense fallback={<Loading />}><Settings catalog={catalog.data} /></Suspense>} />
          <Route path="/modules/:module/:route" element={<ModuleRoute catalog={catalog.data} />} />
          <Route path="*" element={<Missing />} />
        </Routes></Boundary>}
    </ShellLayout>
    {quick && <Boundary><QuickOverlay show={quick} open={setQuick} close={() => setQuick(undefined)} settings={settings} definitions={definitions} /></Boundary>}
  </App></DesignProvider>
}

function ShellLayout(props: {
  desktop: boolean; catalog?: Catalog; menu: MenuItem[]; collapsed: boolean; drawer: boolean; search: boolean
  onCollapse(): void; onDrawer(open: boolean): void; onSearch(open: boolean): void
  onQuick(): void
  logout(): void; loggingOut: boolean; label: string; children: React.ReactNode
}) {
  const { token } = theme.useToken()
  const { pathname: path, hash } = useLocation()
  const active = new Map(props.catalog?.extensions.filter(entry => entry.kind === 'menu').map(entry => [entry.key, entry]))
  const visible = props.menu.filter(item => item.visible && (props.desktop ? item.desktop : item.mobile))
  const select: string[] = path === '/' || path === '/settings' ? [path] : []
  const close = () => props.onDrawer(false)
  function nav(parent: string | null, depth = 0): NonNullable<MenuProps['items']> {
    if (depth > 4) return []
    return visible.filter(item => item.parent === parent).flatMap((item): NonNullable<MenuProps['items']> => {
      const icon = <Icon name={item.icon} />
      if (item.kind === 'group') {
        const children = nav(item.id, depth + 1)
        return children.length ? [{ key: item.id, icon, label: item.label, children }] : []
      }
      if (item.kind === 'external') {
        try {
          if (!['http:', 'https:'].includes(new URL(item.target).protocol)) return []
        } catch { return [] }
        return [{ key: item.id, icon, label: <a href={item.target} target="_blank" rel="noopener noreferrer" onClick={close}>{item.label}</a> }]
      }
      const entry = active.get(item.target)
      if (!entry?.route) return []
      const url = extensionPath(entry.module, entry.route)
      if (url === path) select.push(item.id)
      return [{ key: item.id, icon, label: <Link to={url} onClick={close}>{item.label}</Link> }]
    })
  }
  const items: MenuProps['items'] = [
    { key: '/', label: <Link to="/" onClick={close}>Обзор</Link>, icon: <HomeOutlined /> },
    ...nav(null),
  ]
  const sidebar = <div className="sidebar-content">
    <Brand compact={props.desktop && props.collapsed} />
    <nav aria-label="Основное меню"><Menu theme="dark" mode="inline" selectedKeys={select} items={items} /></nav>
    <nav className="sidebar-settings" aria-label="Системное меню">
      <Menu theme="dark" mode="inline" selectedKeys={select} items={[
        { key: '/settings', label: <Link to="/settings" onClick={close}>Настройки</Link>, icon: <SettingOutlined /> },
      ]} />
    </nav>
  </div>
  return <Layout className="frame" style={{ background: token.colorBgLayout, color: token.colorText,
    '--shell-primary': token.colorPrimary, '--shell-muted': token.colorTextSecondary } as React.CSSProperties}>
    {props.desktop ? <Layout.Sider width={234} collapsedWidth={72} collapsed={props.collapsed} className="sider">{sidebar}</Layout.Sider>
      : <Drawer open={props.drawer} width={280} placement="left" onClose={close} closable={false}
        styles={{ body: { padding: 0 } }} aria-label="Меню">{sidebar}</Drawer>}
    <Layout style={{ minWidth: 0 }}>
      <Layout.Header className="topbar" style={{ background: token.colorBgContainer, borderColor: token.colorBorderSecondary }}>
        <Flex align="center" gap={12} className="topbar-inner">
          <Button type="text" aria-label={props.desktop ? 'Свернуть или развернуть меню' : 'Открыть меню'}
            icon={props.desktop ? props.collapsed ? <MenuUnfoldOutlined /> : <MenuFoldOutlined /> : <MenuOutlined />}
            onClick={props.desktop ? props.onCollapse : () => props.onDrawer(true)} />
          <Typography.Text strong className="current-page">{path === '/' ? 'Personal Dashboard' : props.label}</Typography.Text>
          <div className="header-spacer" />
          <Button type={props.desktop ? 'default' : 'text'} className="search-trigger" aria-label="Поиск"
            icon={<SearchOutlined />} disabled={!props.catalog} onClick={() => props.onSearch(true)}>{props.desktop && 'Поиск'}</Button>
          <Dropdown menu={{ items: [{ key: 'logout', icon: <LogoutOutlined />, label: 'Выйти', disabled: props.loggingOut }], onClick: props.logout }} trigger={['click']}>
            <Button type="text" className="profile-trigger" aria-label="Меню сессии"><span>PD</span></Button>
          </Dropdown>
        </Flex>
      </Layout.Header>
      <Layout.Content className={path === '/' ? 'content content-overview' : 'content'}>{props.children}</Layout.Content>
      {!props.desktop && <nav className="mobile-nav" aria-label="Быстрая навигация"
        style={{ background: token.colorBgContainer, borderColor: token.colorBorderSecondary }}>
        <Link aria-current={path === '/' && !hash ? 'page' : undefined} to="/" onClick={() => window.scrollTo(0, 0)}><HomeOutlined aria-hidden />Обзор</Link>
        <Link aria-current={path === '/' && hash === '#calendar' ? 'page' : undefined} to="/#calendar"
          onClick={() => document.getElementById('calendar')?.scrollIntoView({ block: 'start' })}><CalendarOutlined aria-hidden />Календарь</Link>
        <Button className="mobile-quick" type="primary" shape="circle" aria-label="Быстрые действия" icon={<PlusOutlined />} onClick={props.onQuick} />
        <Button type="text" onClick={() => props.onDrawer(true)}><MenuOutlined aria-hidden />Модули</Button>
        <Link aria-current={path === '/settings' ? 'page' : undefined} to="/settings"><SettingOutlined aria-hidden />Настройки</Link>
      </nav>}
    </Layout>
    {props.catalog && <Search open={props.search} close={() => props.onSearch(false)} catalog={props.catalog} />}
  </Layout>
}

