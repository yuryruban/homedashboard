import type { Exercise } from '../contracts'
import { muscleName } from '../classification'
import { localExerciseMedia } from './catalog-media'

type Info = [english: string, category?: string, primary?: string]
const information: Record<string, Info> = {
  'Приседание со штангой': ['Barbell back squat'],
  'Приседание с собственным весом': ['Bodyweight squat'],
  'Жим штанги лёжа': ['Barbell bench press', undefined, 'Середина груди'],
  'Наклонный жим гантелей': ['Incline dumbbell press', undefined, 'Верх груди'],
  'Отжимания': ['Push-up'], 'Сведение рук в кроссовере': ['Cable crossover'],
  'Становая тяга': ['Conventional deadlift'], 'Румынская тяга': ['Romanian deadlift'],
  'Подтягивания': ['Pull-up', undefined, 'Широчайшие'], 'Тяга верхнего блока': ['Lat pulldown', undefined, 'Широчайшие'],
  'Тяга гантели в наклоне': ['One-arm dumbbell row', undefined, 'Широчайшие'], 'Тяга нижнего блока': ['Seated cable row'],
  'Жим гантелей над головой': ['Dumbbell shoulder press', undefined, 'Передняя дельта'],
  'Подъём гантелей в стороны': ['Dumbbell lateral raise', undefined, 'Средняя дельта'],
  'Разведение гантелей в наклоне': ['Bent-over dumbbell reverse fly', undefined, 'Задняя дельта'],
  'Сгибание рук с гантелями': ['Dumbbell biceps curl'], 'Сгибание рук со штангой': ['Barbell biceps curl'],
  'Молотковые сгибания': ['Hammer curl'], 'Разгибание рук на блоке': ['Cable triceps pushdown'],
  'Разгибание гантели из-за головы': ['Overhead dumbbell triceps extension'], 'Сгибание кистей': ['Wrist curl'],
  'Жим ногами': ['Leg press'], 'Болгарский сплит-присед': ['Bulgarian split squat'], 'Обратные выпады': ['Reverse lunge'],
  'Разгибание ног': ['Leg extension'], 'Сгибание ног': ['Leg curl'], 'Подъём на носки': ['Standing calf raise'],
  'Ягодичный мост': ['Glute bridge'], 'Подъём таза со штангой': ['Barbell hip thrust'], 'Скручивания': ['Crunch'],
  'Подъём коленей в висе': ['Hanging knee raise'],
  'Интервальный бег': ['Interval running', 'Интервальный бег'], 'Спринт': ['Sprint', 'Спринт'],
  'Темповый бег': ['Tempo run', 'Темповый бег'], 'Длительный бег': ['Long run', 'Длительный бег'],
  'Бег на дорожке': ['Treadmill running', 'Беговая дорожка'],
  'Бег с высоким подниманием бедра': ['High knees', 'Беговая техника', 'Сгибатели бедра'], 'A-skip': ['A-skip running drill', 'Беговая техника'],
  'Бой с тенью': ['Shadowboxing', 'Бой с тенью'], 'Работа на мешке': ['Heavy bag training', 'Работа на мешке'],
  'Работа на лапах': ['Focus mitt training', 'Работа на лапах'], 'Джеб': ['Jab', 'Удары'],
  'Прямой задней рукой': ['Cross punch', 'Удары'], 'Боковой удар': ['Hook punch', 'Удары'],
  'Комбинация джеб — прямой': ['Jab cross combination', 'Комбинации'], 'Уклоны и нырки': ['Slip and roll', 'Защита'],
  'Перемещения в стойке': ['Boxing footwork', 'Перемещения'], 'Скакалка': ['Jump rope', 'Скакалка'],
  'Планка': ['Forearm plank'], 'Боковая планка': ['Side plank'], 'Фермерская прогулка': ['Farmer carry'],
  'Берпи': ['Burpee', undefined, 'Всё тело'], 'Шаг на тумбу': ['Box step-up', undefined, 'Квадрицепсы'],
  'Махи гирей': ['Kettlebell swing'], 'Альпинист': ['Mountain climber'],
  'Гребной тренажёр': ['Rowing machine', 'Тренажёры'], 'Велотренажёр': ['Stationary bike', 'Тренажёры'],
  'Эллиптический тренажёр': ['Elliptical trainer', 'Тренажёры'], 'Быстрая ходьба': ['Brisk walking', 'Ходьба'],
  'Круги руками': ['Arm circles', 'Динамическая разминка', 'Плечи'], 'Махи ногой': ['Leg swings', 'Динамическая разминка'],
  'Шаги с подъёмом колена': ['High knee march', 'Динамическая разминка', 'Сгибатели бедра'],
  'Растяжка икр у стены': ['Wall calf stretch', 'Растяжка'], 'Растяжка сгибателей бедра': ['Kneeling hip flexor stretch', 'Растяжка', 'Сгибатели бедра'],
  'Растяжка грудных мышц у двери': ['Doorway chest stretch', 'Растяжка'], 'Поворот грудного отдела лёжа': ['Open book stretch', 'Мобильность'],
  'Колено к стене': ['Knee-to-wall ankle mobilization', 'Мобильность'],
}
export const isBuiltinExercise = (id: string) => id.startsWith('f60a0f00-6830-44c9-9000-')
const legacyPrimary: Record<string, string> = {
  'Шаг на тумбу': 'Ноги', 'Растяжка сгибателей бедра': 'Ноги', 'Бег с высоким подниманием бедра': 'Ноги',
  'Шаги с подъёмом колена': 'Ноги', 'Берпи': 'Корпус',
}
export function enrichExercise(value: Exercise): Exercise {
  const info = isBuiltinExercise(value.id) ? information[value.name] : undefined
  const primary = value.primary.map(muscleName)
  const secondary = value.secondary.map(muscleName)
  if (!info) return { ...value, primary, secondary }
  const [english, category, precise] = info
  const media = !value.image && !value.imageRemoved ? localExerciseMedia[value.name] : undefined
  if (!value.primaryCustomized && precise && primary.length === 1 && (primary[0] === muscleName(legacyPrimary[value.name] ?? precise) ||
      ['Грудь', 'Спина', 'Плечи'].includes(primary[0]))) primary[0] = precise
  return { ...value, ...media, primary, secondary, aliases: value.aliases ?? [english], category: value.category === undefined ? category : value.category }
}

