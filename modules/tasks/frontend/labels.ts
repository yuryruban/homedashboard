import type { TaskSettings } from '../contracts'

export const viewNames: Record<TaskSettings['defaultView'], string> = {
  inbox: 'Входящие', today: 'Сегодня', upcoming: 'Предстоящие', all: 'Все задачи', lists: 'Списки',
  completed: 'Выполненные', archive: 'Архив',
}
export const modeNames: Record<TaskSettings['defaultMode'], string> = { list: 'Список', board: 'Доска', calendar: 'Календарь' }
export const groupNames: Record<TaskSettings['group'], string> = {
  none: 'Без группировки', status: 'По статусу', date: 'По дате', priority: 'По приоритету', list: 'По списку', tag: 'По тегам',
}
export const sortNames: Record<TaskSettings['sort'], string> = {
  manual: 'Вручную', due: 'По сроку', priority: 'По приоритету', status: 'По статусу', list: 'По списку', tag: 'По тегам',
  updated: 'По изменениям', title: 'По названию',
}
export const priorities = ['Без приоритета', 'Низкий', 'Средний', 'Высокий', 'Критический']
export const priorityColors = ['default', 'blue', 'gold', 'volcano', 'red']
export const priorityOptions = priorities.map((label, value) => ({ label, value }))
export const weekdayOptions = ['Вс', 'Пн', 'Вт', 'Ср', 'Чт', 'Пт', 'Сб'].map((label, value) => ({ label, value }))
export const options = <T extends string>(names: Record<T, string>) =>
  (Object.entries(names) as [T, string][]).map(([value, label]) => ({ label, value }))
export const dateLabel = (value: string, timeZone: string, includeTime = false) => new Intl.DateTimeFormat('ru', {
  timeZone, day: 'numeric', month: 'short', ...(includeTime ? { hour: '2-digit', minute: '2-digit' } : {}),
}).format(new Date(value))
