import type { ModuleFrontend } from '../../../packages/ui/runtime'
import { Overview, SummaryWidget } from './overview'

export const frontend: ModuleFrontend = {
  routes: { overview: Overview },
  widgets: { summary: SummaryWidget },
}
