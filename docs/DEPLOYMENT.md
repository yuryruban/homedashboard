# Развёртывание на Ubuntu

## Первый запуск

1. Установите Docker Engine с Compose plugin и Nginx на Ubuntu. Используйте [инструкцию Docker для Ubuntu](https://docs.docker.com/engine/install/ubuntu/).
2. Направьте DNS A на IPv4 сервера. Добавляйте AAAA только при рабочем IPv6. Откройте входящие 80 и 443. Сохраните доступ по SSH для администрирования.
3. Скопируйте `.env.example` в `.env`, ограничьте доступ командой `chmod 600 .env`. Задайте `APP_ORIGIN=https://dashboard.example.com`, уникальный `POSTGRES_PASSWORD` и `DATABASE_URL=postgresql://dashboard:<url-encoded-password>@db:5432/dashboard`. Введите пароль в `pnpm auth:hash` на машине с Node.js 24 и запишите результат в `DASHBOARD_PASSWORD_HASH` в одинарных кавычках. Оставьте `DASHBOARD_PASSWORD` пустым.
4. Скопируйте `infrastructure/nginx/ubuntu.conf` в `/etc/nginx/sites-available/personal-dashboard`, замените `dashboard.example.com` своим доменом и включите конфигурацию симлинком в `sites-enabled`. Выполните `sudo nginx -t && sudo systemctl reload nginx`.
5. Запустите `./infrastructure/scripts/deploy.sh`. Скрипт собирает образы, ждёт PostgreSQL, применяет миграции отдельным контейнером и ждёт готовности Backend и Frontend. Только Nginx на хосте принимает внешние подключения. Frontend опубликован на `127.0.0.1:8080`, Backend и БД не имеют опубликованных портов.
6. Установите Certbot для Nginx по [инструкции Certbot](https://certbot.eff.org/instructions?ws=nginx&os=snap). Выполните команды ниже. Certbot установит TLS-конфигурацию и перенаправление. Периодический таймер Snap продлевает сертификат. Проверьте HTTPS и вход с браузера.

```bash
sudo certbot --nginx --redirect -d dashboard.example.com
sudo certbot renew --dry-run
systemctl status snap.certbot.renew.timer
curl --fail https://dashboard.example.com/api/health
```

## Безопасное обновление

Подготовьте проверенный релиз, сохраните текущую версию исходников и конфигурации, проверьте план SQL и место на диске. Запустите `./infrastructure/scripts/update.sh` из корня. После сборки скрипт останавливает работающий Backend, создаёт backup и применяет миграции. Для существующей установки backup создаётся и при уже остановленном Backend. Запускайте операции последовательно. При ошибке миграции скрипт оставляет Backend остановленным. Проверьте журнал `docker compose logs` и состояние миграции. Перед откатом к коду, несовместимому с новой схемой, восстановите совместимый backup. При успехе проверьте `docker compose ps`, HTTPS health и вход.

## Автоматическое обновление из GitHub

GitHub Actions проверяет pull request в `main` и каждый push в `main`. Проверки включают типизацию, сборку, модульные тесты, миграции на отдельной PostgreSQL и интеграционный тест API.

На сервере таймер `homedashboard-deploy.timer` проверяет вершину `main` каждые две минуты после завершения предыдущей проверки. Сервис выполняет обновление только после успешного запуска `ci.yml` для того же SHA в `main`. Репозиторий и статус CI читаются по HTTPS из публичного GitHub без токена. Сервис требует чистую ветку `main` на сервере и применяет только fast-forward.

Для установки в `/var/www/homedashboard` скопируйте проверенный `infrastructure/scripts/auto-deploy.sh` в `/usr/local/sbin/homedashboard-auto-deploy`, а два файла из `infrastructure/systemd/` — в `/etc/systemd/system/`. Храните параметры сервера в `/etc/homedashboard/auto-deploy.env`:

```ini
DASHBOARD_GITHUB_REPOSITORY=yuryruban/homedashboard
DASHBOARD_PUBLIC_URL=https://task-backend.id8.ru
DASHBOARD_COMPOSE_OVERRIDE=/etc/homedashboard/compose.yml
```

На этом сервере `/etc/homedashboard/compose.yml` заменяет список портов Frontend на `127.0.0.1:18080:80` через `ports: !override` (Compose 2.24.4+). Примените конфигурацию командами `systemctl daemon-reload` и `systemctl enable --now homedashboard-deploy.timer`. Журнал доступен через `journalctl -u homedashboard-deploy.service`, последний развёрнутый SHA — в `/var/lib/homedashboard-deploy/deployed`.

Если обновление завершилось ошибкой, сервис сохраняет SHA в `/var/lib/homedashboard-deploy/failed` и пропускает его в следующих циклах. Разберите сбой и состояние БД по процедуре выше. После исправления удалите файл `failed` для повтора того же SHA и запустите `systemctl start homedashboard-deploy.service`. При изменении самого скрипта или unit-файлов обновите их установленные копии.

## Резервное копирование и восстановление

```bash
./infrastructure/scripts/backup.sh
./infrastructure/scripts/restore.sh --confirm /полный/путь/к/dashboard-....dump
docker compose --profile ops run --rm migrate
docker compose up -d --wait backend frontend
```

Backup хранится в `backups/` или в `DASHBOARD_BACKUP_DIR`. Формат PostgreSQL custom. Копия записывается во временный файл с ограниченными правами и публикуется после проверки оглавления. Храните защищённую копию вне сервера. Восстановление принимает доверенный архив, наполняет временную БД, аннулирует восстановленные сессии и переключает имена баз в одной транзакции после остановки Backend. Предыдущая БД остаётся в томе с именем, которое напечатает скрипт. Удаляйте её отдельно после проверки данных и наличия резервной копии. Если восстановление завершилось ошибкой, проверьте журнал и запустите прежний Backend, когда проверите состояние БД.
