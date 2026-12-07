import { useQuery } from '@tanstack/react-query'
import { Card, Statistic } from 'antd'
import { Failure, Loading, Page } from '../../../packages/ui'
import { useRuntime } from '../../../packages/ui/runtime'
import type { Summary } from '../contracts'

export function SummaryWidget() {
  const runtime = useRuntime()
  const query = useQuery({
    queryKey: ['module', '__MODULE_ID__', 'summary'],
    queryFn: () => runtime.request<Summary>('modules/__MODULE_ID__/summary'),
  })
  if (query.isPending) return <Loading />
  if (query.error) return <Failure error={query.error} retry={() => void query.refetch()} />
  return <Statistic title="Записи" value={query.data.count} />
}

export function Overview() {
  return <Page title="__MODULE_ID__"><Card><SummaryWidget /></Card></Page>
}
