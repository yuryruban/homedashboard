# Personal Dashboard

Личная панель для одного пользователя. React и Ant Design обслуживают адаптивный интерфейс и PWA. NestJS предоставляет REST и защищённую спецификацию OpenAPI. PostgreSQL хранит сессии, настройки, состояние модулей и данные. «Заметки» показывают полный жизненный цикл функционального модуля.

## Локальный запуск

Требуются Node.js 24 LTS (от 24.15), pnpm 11.25.0 и Docker Compose.

```bash
cp .env.example .env
pnpm install --frozen-lockfile
docker compose -f docker-compose.dev.yml up -d --wait
pnpm db:migrate
pnpm dev
```

Перед запуском Compose задайте в `.env` уникальные `POSTGRES_PASSWORD` и `DASHBOARD_PASSWORD` (от 12 символов). Заполните `DATABASE_URL` тем же паролем PostgreSQL с URL-кодированием. Вместо локального пароля можно использовать хеш из `pnpm auth:hash`. Хеш в `.env` заключайте в одинарные кавычки. Откройте [localhost:5173](http://127.0.0.1:5173). После изменения ENV, манифеста или схемы перезапустите `pnpm dev`.

`pnpm check` проверяет типы и реестр, `pnpm test` собирает обе части и запускает тесты контрактов и безопасности. `pnpm test:integration` выполняется против изолированного запущенного приложения с `TEST_BASE_URL`, `TEST_PASSWORD` и при необходимости `TEST_ORIGIN`. Интеграционный тест меняет временные настройки и данные.

## Развёртывание и расширение

- [Ubuntu, Nginx, Let's Encrypt и операции с БД](docs/DEPLOYMENT.md).
- [Границы архитектуры](docs/ARCHITECTURE.md).
- [Добавление модуля через pnpm module:create](docs/FUNCTIONAL_MODULES_STANDARD.md).
- [Реестр модулей](docs/MODULES_REGISTRY.md).
- [Отчёт о проверке](docs/VERIFICATION.md).
