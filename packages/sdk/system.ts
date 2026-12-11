import { z } from 'zod'
import { extensionId, icons, moduleId } from './index'

export const menuItem = z.strictObject({
  id: z.string().uuid(),
  parent: z.string().uuid().nullable(),
  label: z.string().trim().min(1).max(80),
  icon: z.enum(icons),
  kind: z.enum(['module', 'group', 'external']),
  target: z.string().max(2048),
  visible: z.boolean(),
  desktop: z.boolean(),
  mobile: z.boolean(),
})
export const menuSchema = z.array(menuItem).max(120)
export const widgetsSchema = z.array(z.strictObject({
  key: z.string().max(90),
  visible: z.boolean(),
})).max(150)
export const appearanceSchema = z.strictObject({ theme: z.enum(['light', 'dark']) })
export const calendarModes = ['day', 'week', 'month'] as const
export const overviewBlocks = ['events', 'quick', 'attention', 'progress', 'widgets'] as const
const dashboardKey = z.string().refine(value => {
  const [module, extension, ...rest] = value.split(':')
  return !rest.length && moduleId.safeParse(module).success && extensionId.safeParse(extension).success
})
export const dashboardSchema = z.strictObject({
  defaultMode: z.enum(calendarModes),
  lastMode: z.enum(calendarModes).nullable(),
  showCompleted: z.boolean(),
  sources: z.record(dashboardKey, z.strictObject({
    events: z.boolean(), quick: z.boolean(), color: z.string().regex(/^#[0-9a-f]{6}$/i),
  })),
  blocks: z.array(z.strictObject({ id: z.enum(overviewBlocks), visible: z.boolean() })).length(overviewBlocks.length)
    .refine(blocks => new Set(blocks.map(block => block.id)).size === overviewBlocks.length),
})
export type DashboardPreference = z.infer<typeof dashboardSchema>
export const defaultDashboard = (): DashboardPreference => ({
  defaultMode: 'week', lastMode: null, showCompleted: true, sources: {},
  blocks: overviewBlocks.map(id => ({ id, visible: id !== 'widgets' })),
})
export type MenuItem = z.infer<typeof menuItem>
export type WidgetPreference = z.infer<typeof widgetsSchema>[number]
export interface Stored<T> { value: T; revision: number }
