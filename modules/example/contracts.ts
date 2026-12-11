import { z } from 'zod'
import { defineService } from '../../packages/sdk'
import type { EventContract } from '../../packages/sdk'

export const noteInput = z.strictObject({
  title: z.string().trim().min(1).max(120),
  body: z.string().trim().max(5000),
  calendarDay: z.iso.date().nullable().optional(),
})
export type NoteInput = z.infer<typeof noteInput>
export interface Note extends NoteInput { id: string; createdAt: string; updatedAt: string }
export const noteChanged: EventContract<{ id: string; operation: 'created' | 'updated' | 'deleted' }> = {
  name: 'example.note.changed',
  version: 1,
  payload: z.strictObject({
    id: z.string().uuid(),
    operation: z.enum(['created', 'updated', 'deleted']),
  }),
}
export const notesService = defineService<{ count(): Promise<number> }>('example.notes', 1)

export const noteSettings = z.strictObject({ recentLimit: z.number().int().min(1).max(10) })
export type NoteSettings = z.infer<typeof noteSettings>
