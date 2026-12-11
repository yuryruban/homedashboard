import type { ModuleFrontend } from '../../../packages/ui/runtime'
import { NotesPage, NotesSettings, QuickNote, RecentNotes } from './notes'
import type { Note } from '../contracts'

export const frontend: ModuleFrontend = {
  dashboard: { overview: {
    color: '#e58634',
    order: 40,
    quick: { label: 'Новая заметка', Form: QuickNote },
    async load(runtime, { from, to }) {
      const notes = await runtime.request<{ id: string; title: string; calendarDay: string }[]>(`modules/example/notes/calendar?from=${from}&to=${to}`)
      return { events: notes.map(note => ({ id: note.id, title: note.title, date: note.calendarDay, route: '/modules/example/notes?note=' + note.id })) }
    },
  } },
  routes: { notes: NotesPage, preferences: NotesSettings },
  widgets: { recent: RecentNotes },
  search: {
    'find-notes': async (runtime, query) => {
      const notes = await runtime.request<Note[]>(`modules/example/notes?limit=6&q=${encodeURIComponent(query.slice(0, 120))}`)
      return notes.map(note => ({ key: note.id, label: note.title, route: `notes?note=${note.id}` }))
    },
  },
}
