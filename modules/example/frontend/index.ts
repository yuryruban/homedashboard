import type { ModuleFrontend } from '../../../packages/ui/runtime'
import { NotesPage, NotesSettings, RecentNotes } from './notes'
import type { Note } from '../contracts'

export const frontend: ModuleFrontend = {
  routes: { notes: NotesPage, preferences: NotesSettings },
  widgets: { recent: RecentNotes },
  search: {
    'find-notes': async (runtime, query) => {
      const notes = await runtime.request<Note[]>(`modules/example/notes?limit=6&q=${encodeURIComponent(query.slice(0, 120))}`)
      return notes.map(note => ({ key: note.id, label: note.title, route: `notes?note=${note.id}` }))
    },
  },
}
