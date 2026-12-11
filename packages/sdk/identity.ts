export const icons = ['home', 'notes', 'app', 'link', 'folder', 'settings', 'star', 'tasks', 'training', 'learning'] as const
export type IconName = typeof icons[number]
export const extensionPath = (module: string, route: string) => `/modules/${module}/${route}`
