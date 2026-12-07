import { z } from 'zod'
import { defineService } from '../../packages/sdk'
import type { EventContract } from '../../packages/sdk'

export interface Summary { count: number }
export const summaryService = defineService<{ summary(): Promise<Summary> }>('__MODULE_ID__.summary', 1)
export const refreshed: EventContract<Summary> = {
  name: '__MODULE_ID__.refreshed',
  version: 1,
  payload: z.strictObject({ count: z.number().int().min(0) }),
}
export const settings = z.strictObject({ showSummary: z.boolean() })
