import { z } from 'zod'
import { icons } from './index'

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
export type MenuItem = z.infer<typeof menuItem>
export type WidgetPreference = z.infer<typeof widgetsSchema>[number]
export interface Stored<T> { value: T; revision: number }
