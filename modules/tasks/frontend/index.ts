import type { ModuleFrontend } from '../../../packages/ui/runtime'
import type { TaskPage } from '../contracts'
import { endpoint } from './api'
import { TasksPage } from './page'
import { TasksSettings } from './settings'
import { TodayWidget, OverdueWidget, UpcomingWidget, QuickAddWidget, StatisticsWidget } from './widgets'
import { tasksDashboard } from './dashboard'

export const frontend: ModuleFrontend = {
  dashboard: { overview: tasksDashboard },
  routes: { board: TasksPage, preferences: TasksSettings },
  widgets: {
    today: TodayWidget, overdue: OverdueWidget, upcoming: UpcomingWidget,
    'quick-add': QuickAddWidget, statistics: StatisticsWidget,
  },
  search: {
    'find-tasks': async (runtime, query) => {
      const text = encodeURIComponent(query.slice(0, 180))
      const [active, archived] = await Promise.all([
        runtime.request<TaskPage>(`${endpoint}?q=${text}&limit=6&sort=updated`),
        runtime.request<TaskPage>(`${endpoint}?q=${text}&limit=3&sort=updated&view=archive`),
      ])
      return [...active.tasks, ...archived.tasks].slice(0, 8).map(task => ({
        key: task.id, label: task.title, route: `board?task=${task.id}`,
      }))
    },
  },
}
