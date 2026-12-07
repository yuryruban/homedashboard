import { QueryClient } from '@tanstack/react-query'
import { create } from 'zustand'
import type { Extension, Manifest } from '../../../packages/sdk'
import type { Runtime } from '../../../packages/ui/runtime'

interface Session { csrf: string; expiresAt: string }
interface AuthState {
  session: Session | null
  setSession(session: Session | null): void
}
export const useAuth = create<AuthState>(set => ({
  session: null, setSession: session => set({ session }),
}))
export const queryClient = new QueryClient({
  defaultOptions: { queries: { retry: false, staleTime: 15000 } },
})
export function clearSession() {
  useAuth.getState().setSession(null)
  queryClient.clear()
}
export class ApiError extends Error {
  constructor(readonly status: number, message: string) { super(message) }
}
export const request: Runtime['request'] = async <T>(route: string, method = 'GET', data?: unknown): Promise<T> => {
  const session = useAuth.getState().session
  const response = await fetch(`/api/${route}`, {
    method, cache: 'no-store', credentials: 'same-origin',
    headers: method === 'GET' ? undefined : {
      'Content-Type': 'application/json', ...(session ? { 'X-CSRF-Token': session.csrf } : {}),
    },
    body: method === 'GET' ? undefined : JSON.stringify(data ?? {}),
  })
  if (session && useAuth.getState().session !== session) throw new ApiError(401, 'Сессия завершена')
  if (!response.ok) {
    if (response.status === 401 && route !== 'auth/login' && session) clearSession()
    const error = await response.json().catch(() => ({}))
    throw new ApiError(response.status, Array.isArray(error.message) ? error.message.join(', ')
      : error.message ?? 'Сервис временно недоступен')
  }
  return response.status === 204 ? undefined as T : response.json()
}
export interface Catalog {
  version: string
  modules: (Manifest & { enabled: boolean })[]
  extensions: Extension[]
  installed: Extension[]
}
