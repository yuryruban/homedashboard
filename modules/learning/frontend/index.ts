import type { ModuleFrontend } from '../../../packages/ui/runtime'
import { DecksPage } from './decks'
import { StudyPage } from './study'
import { HistoryPage, StatisticsPage } from './statistics'
import './learning.css'

export const frontend: ModuleFrontend = {
  routes: { decks: DecksPage, study: StudyPage, statistics: StatisticsPage, history: HistoryPage },
  widgets: {},
}
