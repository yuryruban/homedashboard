# Реестр модулей

| ID | Назначение | Код и контракт |
| --- | --- | --- |
| `example` | Заметки, CRUD, виджет, быстрые действия, поиск и настройки | [README](../modules/example/README.md), [manifest](../modules/example/manifest.json), [contracts](../modules/example/contracts.ts) |
| `learning` | Наборы карточек, запоминание, интервальное повторение и статистика | [README](../modules/learning/README.md), [manifest](../modules/learning/manifest.json), [contracts](../modules/learning/contracts.ts) |
| `tasks` | Трекер задач, списки, доска, календарь, повторение, напоминания и виджеты | [README](../modules/tasks/README.md), [manifest](../modules/tasks/manifest.json), [contracts](../modules/tasks/contracts.ts) |
| `traning` | Тренировки, каталог упражнений, шаблоны, измерения, статистика и напоминания | [Функциональность](TRAINING_MODULE.md), [README](../modules/traning/README.md), [manifest](../modules/traning/manifest.json), [contracts](../modules/traning/contracts.ts) |

Ядро всегда доступно. За функциональные возможности отвечает таблица выше. Канонический список при сборке берётся из `modules/*/manifest.json`. Файлы `core/generated` пересоздаются командами проверок и сборки. Текущее состояние доступно в «Настройки → Модули» и через `/api/system/catalog`. При добавлении или удалении модуля обновите этот индекс.
