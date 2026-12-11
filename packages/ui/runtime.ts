import { createContext, useContext } from 'react'
import type { ComponentType } from 'react'
import type { CalendarRange } from '../sdk/calendar'

export interface Runtime {
  request<T>(route: string, method?: 'GET' | 'POST' | 'PUT' | 'DELETE', data?: unknown): Promise<T>
}
export const RuntimeContext = createContext<Runtime | null>(null)
export function useRuntime() {
  const runtime = useContext(RuntimeContext)
  if (!runtime) throw new Error('Dashboard runtime unavailable')
  return runtime
}
export interface SearchResult { key: string; label: string; route: string }
export interface DashboardRange extends CalendarRange {
  today: string
  timeZone: string
}
export interface DashboardFormProps {
  date: string
  close(): void
  navigate(route: string): void
}
export interface DashboardCommandProps extends DashboardFormProps {
  event: DashboardEvent
}
export interface DashboardEvent {
  id: string
  date: string
  time?: string
  title: string
  detail?: string
  completed?: boolean
  route?: string
  primary?: string
  openWithPrimary?: boolean
  commands?: string[]
}
export type DashboardCommand = {
  label: string
  icon?: 'check' | 'play' | 'move'
} & ({ run(runtime: Runtime, event: DashboardEvent): Promise<string | void> }
  | { Form: ComponentType<DashboardCommandProps> })
export interface DashboardData {
  events: DashboardEvent[]
  attention?: DashboardEvent[]
  progress?: { label: string; done: number; total?: number }[]
  plan?: { done: number; total: number }
}
export interface DashboardExtension {
  color: string
  order?: number
  load(runtime: Runtime, range: DashboardRange): Promise<DashboardData>
  quick?: { label: string; Form: ComponentType<DashboardFormProps> }
  commands?: Record<string, DashboardCommand>
}
export interface ModuleFrontend {
  routes: Record<string, ComponentType>
  widgets: Record<string, ComponentType>
  search?: Record<string, (runtime: Runtime, query: string) => Promise<SearchResult[]>>
  dashboard?: Record<string, DashboardExtension>
}
