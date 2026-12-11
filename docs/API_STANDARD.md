# REST API

Базовый путь `/api`. Защищённая спецификация `GET /api/system/openapi.json` генерируется из контроллеров NestJS. Формат записи — JSON. Для всех операций записи сервер проверяет `Origin`. После входа требуется `X-CSRF-Token` из ответа `login` или `session`.

| Путь | Методы |
| --- | --- |
| `/health` | GET, публичная готовность БД |
| `/auth/login`, `/auth/session`, `/auth/logout` | POST, GET, POST соответственно |
| `/system/catalog` | GET, установленные модули и активные расширения |
| `/system/modules/:id` | PUT `{ enabled }` |
| `/system/preferences/:key` | GET/PUT, ключи `menu`, `widgets`, `appearance`, `dashboard` |
| `/system/diagnostics`, `/system/journal` | GET, состояние и последние 50 событий |
| `/modules/example/notes` | GET/POST список и создание, GET/PUT/DELETE `/:id`, GET `/overview` и `/calendar`, GET/PUT `/preferences` |

Предпочтения ядра используют `{ revision, value }`. PUT с устаревшей ревизией возвращает 409. Для сброса меню передайте `value: null` и текущую ревизию. Остальные ошибки содержат `message`. 400 означает невалидный запрос, 401 — отсутствие сессии, 403 — неверный origin или CSRF, 404 — отсутствующий ресурс или отключённый модуль, 429 — лимит входа. 204 возвращается без тела. API всегда отдаёт `Cache-Control: no-store`.
