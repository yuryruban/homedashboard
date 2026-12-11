import type { ModuleFrontend } from '../../../packages/ui/runtime'
import { DecksPage } from './decks'
import { StudyPage } from './study'
import { StatisticsPage } from './statistics'
import { HistoryPage } from './history'
import { learningDashboard } from './dashboard'
import './learning.css'

export const frontend: ModuleFrontend = {
  dashboard: { overview: learningDashboard },
  routes: { decks: DecksPage, study: StudyPage, statistics: StatisticsPage, history: HistoryPage },
  widgets: {},
}
