import { z } from 'zod'
import { icons } from './identity.ts'
export { icons, extensionPath } from './identity.ts'
export type { IconName } from './identity.ts'

export const CORE_VERSION = '1.0.0'
export const moduleId = z.string().min(2).max(40).regex(/^[a-z][a-z0-9]*(?:-[a-z0-9]+)*$/)
export const extensionId = z.string().regex(/^[a-z][a-z0-9-]{0,39}$/)
export const extensions = ['menu', 'widget', 'search', 'action', 'settings', 'dashboard'] as const

const extension = z.strictObject({
  id: extensionId,
  kind: z.enum(extensions),
  label: z.string().min(1).max(80),
  icon: z.enum(icons),
  route: z.string().regex(/^[a-z][a-z0-9-]*$/).optional(),
})
export const manifestSchema = z.strictObject({
  id: moduleId,
  name: z.string().min(1).max(80),
  description: z.string().min(1).max(240),
  version: z.string(),
  core: z.string(),
  icon: z.enum(icons),
  enabledByDefault: z.boolean(),
  requires: z.record(moduleId, z.string()),
  optional: z.record(moduleId, z.string()),
  routes: z.array(extensionId),
  extensions: z.array(extension),
})
export type Manifest = z.infer<typeof manifestSchema>
export type Extension = Manifest['extensions'][number] & { module: string; key: string }

export interface EventContract<T> {
  name: string
  version: number
  payload: z.ZodType<T>
}
export interface ServiceContract<T> {
  key: string
  version: number
  signature?: T
}
export const defineService = <T>(key: string, version: number): ServiceContract<T> => ({ key, version })
