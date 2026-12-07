import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import type { Stored } from '../../../packages/sdk/system'
import { request } from './api'

export function usePreference<T>(key: string) {
  const client = useQueryClient()
  const queryKey = ['preference', key]
  const endpoint = `system/preferences/${key}`
  const query = useQuery({ queryKey, queryFn: () => request<Stored<T>>(endpoint) })
  const save = useMutation({
    mutationFn: (value: T | null) => request<Stored<T>>(endpoint, 'PUT', { revision: query.data?.revision, value }),
    onSuccess: stored => client.setQueryData(queryKey, stored),
  })
  return { ...query, save }
}
