# Personal Dashboard

Личная панель для одного пользователя. React и Ant Design обслуживают адаптивный интерфейс и PWA. NestJS предоставляет REST и защищённую спецификацию OpenAPI. PostgreSQL хранит сессии, настройки, состояние модулей и данные. «Заметки» показывают полный жизненный цикл функционального модуля.

## Локальный запуск

Установите Node.js 24 LTS версии 24.15.0 или новее в пределах ветки 24 и запустите Docker Desktop. Откройте терминал в корне репозитория.

### Windows через PowerShell

Если в этой рабочей копии уже установлен локальный Node.js 24.15.0, подключите его в текущем окне PowerShell. При использовании системного Node.js подходящей версии достаточно проверить версию.

```powershell
$nodeDir = '.\node_modules\.dashboard-local\node_modules\node\bin'
if (Test-Path "$nodeDir\node.exe") { $env:Path = (Resolve-Path $nodeDir).Path + ';' + $env:Path }
node --version
if (!(Test-Path .env)) { Copy-Item .env.example .env }
```


## Рабочий запуск на Windows 
```powershell
$env:Path = (Resolve-Path .\node_modules\.dashboard-local\node_modules\node\bin).Path + ';' + $env:Path
```
```sh
docker compose -f docker-compose.dev.yml up -d --wait
npm run db:migrate
npm run dev
```


### macOS через Terminal

Проверьте версию Node.js и создайте локальный файл настроек при первом запуске.

```sh
node --version
[ -f .env ] || cp .env.example .env
```

### Настройка и запуск на обеих системах

При первом запуске заполните `.env`.

- `POSTGRES_PASSWORD` — уникальный пароль PostgreSQL.
- `DATABASE_URL` — строка подключения из примера. Замените `CHANGE_ME` паролем PostgreSQL, закодировав специальные символы для URL. Если задаёте `DEV_DB_PORT`, укажите тот же порт в строке подключения.
- `DASHBOARD_PASSWORD` — отдельный пароль для входа в панель длиной от 12 символов. Если используете хеш, создайте его командой `npm run auth:hash` после установки зависимостей, запишите в `DASHBOARD_PASSWORD_HASH` в одинарных кавычках и оставьте `DASHBOARD_PASSWORD` пустым.

В новой рабочей копии или после изменения зависимостей установите пакеты закреплённой версией pnpm.

```sh
npx --yes pnpm@11.25.0 install --frozen-lockfile
```

Для запуска выполните команды по очереди в том же терминале.

```sh
docker compose -f docker-compose.dev.yml up -d --wait
npm run db:migrate
npm run dev
```

Откройте [панель](http://127.0.0.1:5173/) и введите пароль панели. После изменения `.env`, манифеста или схемы перезапустите `npm run dev`.

Для остановки нажмите `Ctrl+C` и выполните команду ниже. Данные PostgreSQL сохранятся в томе Compose.

```sh
docker compose -f docker-compose.dev.yml down
```

## Проверки

`pnpm check` проверяет типы и реестр, `pnpm test` собирает обе части и запускает тесты контрактов и безопасности. `pnpm test:integration` выполняется против изолированного запущенного приложения с `TEST_BASE_URL`, `TEST_PASSWORD` и при необходимости `TEST_ORIGIN`. Интеграционный тест меняет временные настройки и данные.

## Развёртывание и расширение

- [Ubuntu, Nginx, Let's Encrypt и операции с БД](docs/DEPLOYMENT.md).
- [Границы архитектуры](docs/ARCHITECTURE.md).
- [Добавление модуля через pnpm module:create](docs/FUNCTIONAL_MODULES_STANDARD.md).
- [Реестр модулей](docs/MODULES_REGISTRY.md).
- [Отчёт о проверке](docs/VERIFICATION.md).
