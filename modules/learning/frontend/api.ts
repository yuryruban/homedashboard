import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useRuntime } from '../../../packages/ui/runtime'
import type { Deck, DeckDetail, Score, Statistics, Target } from '../contracts'

export const queryPrefix = ['module', 'learning']
export const path = 'modules/learning/decks'
export const browserZone = Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC'
export const calendarQuery = '?zone=' + encodeURIComponent(browserZone)
export const todayDayName = (day: string) => new Intl.DateTimeFormat('ru', {
  day: 'numeric', month: 'short', timeZone: 'UTC',
}).format(new Date(day + 'T00:00:00Z'))
export const localDate = (value: string | null, zone: string) => value
  ? new Intl.DateTimeFormat('ru', { dateStyle: 'medium', timeStyle: 'short', timeZone: zone }).format(new Date(value)) : '—'

export function deckRoute(id: string, page = 'decks') {
  if (page === 'statistics' || page === 'history') return '/modules/learning/decks?deck=' + encodeURIComponent(id) + '&tab=' + page
  return '/modules/learning/' + page + '?deck=' + encodeURIComponent(id)
}
export function studyRoute(id: string, mode: 'flash' | 'memory', target: Target) {
  const params = new URLSearchParams({ deck: id, mode })
  if (target.kind === 'list') params.set('list', target.list)
  if (target.kind === 'stage') params.set('stage', String(target.stage))
  if (target.kind === 'date') params.set('date', target.day)
  return '/modules/learning/study?' + params
}
export function sessionRoute(deckId: string, sessionId: string) {
  return deckRoute(deckId, 'study') + '&session=' + encodeURIComponent(sessionId)
}
export function useDecks() {
  const runtime = useRuntime()
  return useQuery({ queryKey: [...queryPrefix, 'decks', browserZone],
    queryFn: () => runtime.request<Deck[]>(path + calendarQuery), refetchInterval: 60000 })
}
export function useDeck(id: string | null) {
  const runtime = useRuntime()
  return useQuery({ queryKey: [...queryPrefix, 'decks', id, browserZone], enabled: !!id,
    queryFn: () => runtime.request<DeckDetail>(path + '/' + encodeURIComponent(id!) + calendarQuery), refetchInterval: 60000 })
}

export function useDeckStatistics(id: string | null) {
  const runtime = useRuntime()
  return useQuery({
    queryKey: [...queryPrefix, 'statistics', id, calendarQuery], enabled: !!id,
    queryFn: () => runtime.request<Statistics>(path + '/' + encodeURIComponent(id!) + '/statistics' + calendarQuery),
    refetchInterval: 60000,
  })
}

export function useChange<T, R>(mutationFn: (value: T) => Promise<R>, completed?: (value: R) => void) {
  const client = useQueryClient()
  return useMutation({ mutationFn, onSuccess: value => {
    void client.invalidateQueries({ queryKey: queryPrefix })
    completed?.(value)
  } })
}

export const scoreItems = (score: Score) => [
  { label: 'Правильные ответы', value: score.correct },
  { label: 'Неправильные ответы', value: score.incorrect },
  { label: 'Верно с первой попытки', value: score.firstAccuracy + '%' },
]
