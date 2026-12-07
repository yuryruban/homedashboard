export const views = ['inbox', 'today', 'upcoming', 'all', 'lists', 'completed', 'archive'] as const
export const standardStatuses = ['todo', 'doing', 'waiting', 'done', 'cancelled'] as const
export const terminal = (status: string) => status === 'done' || status === 'cancelled'
