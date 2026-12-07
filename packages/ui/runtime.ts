import { createContext, useContext } from 'react'
import type { ComponentType } from 'react'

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
export interface ModuleFrontend {
  routes: Record<string, ComponentType>
  widgets: Record<string, ComponentType>
  search?: Record<string, (runtime: Runtime, query: string) => Promise<SearchResult[]>>
}
