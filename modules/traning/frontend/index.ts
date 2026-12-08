import type { ModuleFrontend } from '../../../packages/ui/runtime'
import type { Exercise, Workout } from '../contracts'
import { CatalogPage } from './catalog'
import { ExerciseViewPage } from './exercise-details'
import { ExerciseEditorPage } from './exercise-editor'
import { exerciseSearchText } from './exercise-library'
import { normal } from './template-tools'
import { CalendarPage } from './calendar'
import { MeasurementsPage, PreferencesPage } from './parameters'
import { ProgressPage } from './progress'
import { TemplatesPage } from './templates'
import { TemplateBuilderPage } from './template-builder'
import { Active, Goals, Next, Nutrition, Records, Today, Week, Weight } from './widgets'
import { root } from './shared'

export const frontend: ModuleFrontend = {
  routes: { calendar: CalendarPage, exercises: CatalogPage, templates: TemplatesPage, 'template-builder': TemplateBuilderPage,
    'exercise-view': ExerciseViewPage, 'exercise-editor': ExerciseEditorPage,
    measurements: MeasurementsPage, progress: ProgressPage, preferences: PreferencesPage },
  widgets: { next: Next, today: Today, active: Active, week: Week, weight: Weight, nutrition: Nutrition, records: Records, goals: Goals },
  search: {
    'exercise-search': async (runtime, query) => (await runtime.request<Exercise[]>(root + 'exercises'))
      .filter(value => !value.archived && normal(query).split(/\s+/).every(word => exerciseSearchText(value).includes(word)))
      .slice(0, 6).map(value => ({ key: value.id, label: value.name, route: 'exercise-view?exercise=' + value.id })),
    'workout-search': async (runtime, query) => (await runtime.request<Workout[]>(root + 'workouts'))
      .filter(value => value.name.toLowerCase().includes(query.toLowerCase()))
      .slice(0, 6).map(value => ({ key: value.id, label: value.name, route: 'calendar?workout=' + value.id })),
  },
}
