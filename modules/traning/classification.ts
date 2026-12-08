import type { Exercise, Metric } from './contracts'

export const muscleTree: Record<string, string[]> = {
  Грудь: ['Верх груди', 'Середина груди', 'Низ груди'],
  Спина: ['Широчайшие', 'Трапеции', 'Ромбовидные', 'Разгибатели спины'],
  Плечи: ['Передняя дельта', 'Средняя дельта', 'Задняя дельта'],
  Руки: ['Бицепс', 'Трицепс', 'Предплечья'],
  Ноги: ['Квадрицепсы', 'Задняя поверхность бедра', 'Приводящие мышцы', 'Икры', 'Сгибатели бедра'],
  Ягодицы: [], 'Пресс и кор': [], 'Всё тело': [],
}
const aliases: Record<string, string> = { Бицепсы: 'Бицепс', Трицепсы: 'Трицепс', Квадрицепс: 'Квадрицепсы',
  Пресс: 'Пресс и кор', Кор: 'Пресс и кор', Корпус: 'Пресс и кор' }
const parent = new Map(Object.entries(muscleTree).flatMap(([group, children]) => children.map(child => [child, group] as const)))
export const muscleName = (value: string) => aliases[value] ?? value
export function muscleGroup(value: string) {
  const label = muscleName(value)
  const group = parent.get(label)
  return group === 'Руки' || group === 'Ноги' ? label : group ?? label
}
export const muscles = (exercise: Exercise) => [...new Set([...exercise.primary, ...exercise.secondary].map(muscleName))]
export const quickMuscles = ['Грудь', 'Спина', 'Плечи', 'Бицепс', 'Трицепс', 'Предплечья', 'Квадрицепсы',
  'Задняя поверхность бедра', 'Ягодицы', 'Икры', 'Пресс и кор', 'Всё тело']
export const sportCategories: Partial<Record<Exercise['sport'], string[]>> = {
  run: ['Интервальный бег', 'Длительный бег', 'Темповый бег', 'Спринт', 'Беговая техника', 'Беговая дорожка'],
  boxing: ['Удары', 'Комбинации', 'Защита', 'Перемещения', 'Работа на мешке', 'Работа на лапах', 'Бой с тенью', 'Скакалка'],
  cardio: ['Тренажёры', 'Ходьба'], mobility: ['Растяжка', 'Мобильность'], warmup: ['Динамическая разминка'],
}
export function matchesMuscle(wanted: string, values: string[], exercise?: Exercise) {
  return values.some(value => muscleName(value) === wanted || parent.get(muscleName(value)) === wanted) ||
    wanted === 'Всё тело' && !!exercise && (exercise.primary.length >= 3 || exercise.sport === 'functional' && exercise.kind === 'compound')
}
export function defaultMetrics(sport: Exercise['sport'], kind: Exercise['kind'], load?: Exercise['loadKind']): Metric[] {
  if (sport === 'strength') {
    if (load === 'static') return ['seconds', 'restSeconds']
    if (load === 'bodyweight') return ['reps', 'restSeconds']
    return ['weight', 'reps', 'restSeconds']
  }
  if (sport === 'run') return ['distance', 'seconds', 'pace', 'speed']
  if (sport === 'boxing') return ['rounds', 'roundSeconds', 'restSeconds', 'intensity']
  if (kind === 'stretch' || sport === 'cardio' || load === 'static') return ['seconds']
  return ['reps']
}

