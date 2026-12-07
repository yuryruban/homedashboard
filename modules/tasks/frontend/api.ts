import { useInfiniteQuery, useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { App } from 'antd'
import { useRuntime } from '../../../packages/ui/runtime'
import type { Preferences, Task, TaskCreate, TaskMove, TaskPage, TaskStatistics, TaskUpdate } from '../contracts'

export const endpoint = 'modules/tasks'
export const cache = ['module', 'tasks'] as const
export const preferencesKey = [...cache, 'preferences'] as const
export const taskPath = '/modules/tasks/board'
export const settingsPath = '/modules/tasks/preferences'

export function usePreferences() {
  const runtime = useRuntime()
  return useQuery({ queryKey: preferencesKey, queryFn: () => runtime.request<Preferences>(endpoint + '/preferences') })
}

export function useTasks(filters: Record<string, string | undefined>, enabled = true) {
  const runtime = useRuntime()
  const search = new URLSearchParams()
  for (const [key, value] of Object.entries(filters)) if (value) search.set(key, value)
  const limit = 60
  const query = search.toString()
  return useInfiniteQuery({
    queryKey: [...cache, 'list', query], enabled, initialPageParam: 0,
    queryFn: ({ pageParam }) => runtime.request<TaskPage>(`${endpoint}?limit=${limit}&offset=${pageParam}&${query}`),
    getNextPageParam: (last, _pages, offset) => last.more ? offset + limit : undefined,
  })
}

export function useTask(id?: string | null) {
  const runtime = useRuntime()
  return useQuery({
    queryKey: [...cache, 'detail', id], enabled: Boolean(id),
    queryFn: () => runtime.request<Task>(`${endpoint}/${encodeURIComponent(id!)}`),
  })
}

type Action =
  | { kind: 'create'; input: TaskCreate }
  | { kind: 'update'; id: string; input: TaskUpdate }
  | { kind: 'move'; id: string; input: TaskMove }
  | { kind: 'archive'; id: string; archived: boolean }
  | { kind: 'complete' | 'duplicate' | 'delete'; id: string }

export function useTaskMutation() {
  const runtime = useRuntime()
  const client = useQueryClient()
  const { message } = App.useApp()
  return useMutation<Task | void, Error, Action>({
    mutationFn: (action) => {
      if (action.kind === 'create') return runtime.request<Task>(endpoint, 'POST', action.input)
      const path = `${endpoint}/${action.id}`
      switch (action.kind) {
        case 'update': return runtime.request<Task>(path, 'PUT', action.input)
        case 'move': return runtime.request<Task>(path + '/move', 'PUT', action.input)
        case 'archive': return runtime.request<Task>(path + '/archive', 'PUT', { archived: action.archived })
        case 'complete': return runtime.request<Task>(path + '/complete', 'PUT')
        case 'duplicate': return runtime.request<Task>(path + '/duplicate', 'POST')
        case 'delete': return runtime.request<void>(path, 'DELETE')
      }
    },
    onSuccess: data => {
      if (data) client.setQueryData([...cache, 'detail', data.id], data)
      return client.invalidateQueries({ queryKey: cache })
    },
    onError: error => message.error(error.message),
  })
}

export function useStatistics() {
  const runtime = useRuntime()
  return useQuery({
    queryKey: [...cache, 'statistics'],
    queryFn: () => runtime.request<TaskStatistics>(endpoint + '/statistics'),
  })
}
