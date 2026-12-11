import { useQueries } from '@tanstack/react-query'
import { Button } from 'antd'
import { useNavigate } from 'react-router-dom'
import { DashboardDialog } from '../../../packages/ui/DashboardDialog'
import { Failure, Icon, Loading } from '../../../packages/ui'
import { calendarDay } from '../../../packages/sdk/calendar'
import type { DashboardPreference } from '../../../packages/sdk/system'
import type { Extension } from '../../../packages/sdk'
import type { DashboardExtension } from '../../../packages/ui/runtime'
import { loaders } from './dashboard'
import type { Catalog } from './api'

export type Source = Extension & { dashboard: DashboardExtension }
export type QuickRequest = { date: string; key?: string }
export const browserZone = Intl.DateTimeFormat().resolvedOptions().timeZone
export const currentDay = (now = new Date()) => calendarDay(now, browserZone)
export const sourcePrefs = (settings: DashboardPreference, source: Source) => settings.sources[source.key] ??
  { events: true, quick: true, color: source.dashboard.color }

export function useDashboardSources(catalog: Catalog | undefined, enabled: boolean) {
  const entries = (catalog?.extensions ?? []).filter(entry => entry.kind === 'dashboard')
  const definitions = useQueries({ queries: entries.map(entry => ({
    queryKey: ['dashboard-extension', entry.key], enabled, staleTime: Infinity,
    queryFn: async () => {
      const result = await loaders[entry.module]?.()
      const dashboard = result?.frontend.dashboard?.[entry.id]
      if (!dashboard) throw new Error('Расширение обзора недоступно')
      return { ...entry, dashboard }
    },
  })) })
  return {
    sources: definitions.flatMap(query => query.data ? [query.data] : [])
      .sort((a, b) => (a.dashboard.order ?? 100) - (b.dashboard.order ?? 100)),
    pending: definitions.some(query => query.isPending),
    errors: definitions.flatMap((query, index) => query.error ? [{ query, entry: entries[index] }] : []),
  }
}

export function QuickActions({ sources, settings, open, date }: {
  sources: Source[]; settings: DashboardPreference; date: string; open(request: QuickRequest): void
}) {
  const actions = sources.filter(source => source.dashboard.quick && sourcePrefs(settings, source).quick)
  return actions.length ? <div className="overview-quick-grid">
    {actions.map(source => <Button key={source.key} className="overview-quick-button"
      style={{ '--event-color': sourcePrefs(settings, source).color } as React.CSSProperties}
      icon={<Icon name={source.icon} />} onClick={() => open({ date, key: source.key })}>
      {source.dashboard.quick!.label}
    </Button>)}
  </div> : <p className="overview-muted">Нет доступных быстрых действий</p>
}

export function QuickOverlay({ show, close, open, settings, definitions }: {
  show: QuickRequest; close(): void; open(request: QuickRequest): void; settings: DashboardPreference
  definitions: ReturnType<typeof useDashboardSources>
}) {
  const navigate = useNavigate()
  const { sources, pending, errors } = definitions
  const source = sources.find(item => item.key === show.key && sourcePrefs(settings, item).quick)
  const Editor = source?.dashboard.quick?.Form
  if (Editor) return <Editor key={show.key} date={show.date} close={close} navigate={navigate} />
  return <DashboardDialog title="Быстрые действия" close={close}>
    {pending && <Loading />}
    {errors.map(({ entry, query }) => <Failure key={entry.key} error={query.error} retry={() => void query.refetch()} />)}
    <QuickActions sources={sources} settings={settings} open={open} date={show.date} />
  </DashboardDialog>
}
