# Personal Dashboard

| Задача | Сначала прочитать |
| --- | --- |
| Границы и запуск | `docs/ARCHITECTURE.md`, `README.md` |
| Найти или изменить модуль | `docs/MODULES_REGISTRY.md`, README модуля |
| Создать модуль | `docs/FUNCTIONAL_MODULES_STANDARD.md` |
| Контракты, события и расширения | `docs/MODULE_INTEGRATION_STANDARD.md` |
| Интерфейс и PWA | `docs/UI_UX_STANDARD.md` |
| REST и доступ | `docs/API_STANDARD.md`, `docs/SECURITY_STANDARD.md` |
| Схема, миграции и эксплуатация | `docs/DATABASE_STANDARD.md`, `docs/DEPLOYMENT.md` |

`apps/frontend` — оболочка и маршрутизация. `apps/backend` — композиция NestJS.
`core` — системные возможности и сборочный реестр. `modules` — автономные функции.
`packages` — UI и SDK. `database` — схема и миграции. `infrastructure` — Docker/Nginx и операции. `docs` — профильные стандарты.

- Определите область задачи и используйте реестр. Читайте только нужные стандарты и исходники. Пропускайте `node_modules`, сборки, логи, бинарные файлы и крупные сгенерированные файлы.
- Создавайте модули командой `pnpm module:create <module-id>`. Используйте UI и SDK. Связывайте модули через контракты, не импортируйте их внутренности и работайте только с собственными моделями.
- Сохраняйте узкую область изменений. Переиспользуйте текущие сервисы и компоненты. Меняйте только профильную документацию, если изменили поведение или архитектуру.
- Начните с целевых проверок. `pnpm check`, `pnpm build`, `pnpm test`, затем при необходимости `pnpm test:integration` на изолированной БД.
