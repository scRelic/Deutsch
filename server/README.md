# Deutsch API

Сервер использует Node.js 24 LTS, Express, TypeScript, pg и Better Auth. SQL-миграции и зависимости находятся в этой папке. Развёртывание описано в [инструкции для Vercel и Render](../DEPLOY.md).

## Подключение Neon

1. Создайте отдельную базу или ветку в Neon и скопируйте строку подключения из **Connect**. Укажите её в server/.env как DATABASE_URL. Для Neon сервер приводит sslmode=require к sslmode=verify-full и сохраняет остальные параметры, включая channel_binding.
2. Скопируйте .env.example в .env. Сгенерируйте BETTER_AUTH_SECRET командой ниже и сохраните его в .env. В BETTER_AUTH_URL укажите origin API, а в TRUSTED_ORIGINS перечислите разрешённые origins через запятую. Укажите origins без пути и завершающего слеша.
3. Из папки server выполните установку, сборку, миграцию и запуск.

   ```sh
   npm ci
   node -e "console.log(require('node:crypto').randomBytes(32).toString('base64url'))"
   npm run build
   npm run migrate
   npm start
   ```

Для разработки доступна команда npm run dev. Миграции применяются в транзакции. При повторном запуске уже применённые файлы сверяются по контрольной сумме. Для миграций используйте роль с DDL-правами, для приложения — роль без SUPERUSER и BYPASSRLS, с правами на используемые таблицы. Для приложения можно использовать pooled URL Neon с теми же параметрами TLS.

В production клиент и API используют один HTTPS-origin через прокси Vercel. Cookie хостовые, HttpOnly, SameSite=Lax и Secure. При нескольких экземплярах API общий лимит Express действует на экземпляр, а лимиты Better Auth хранятся в PostgreSQL. Отправка писем для подтверждения регистрации не настроена.

## Маршруты

При разработке frontend на http://localhost:5173 обращается к API на http://localhost:3000. Используйте один hostname для обоих процессов. Если адрес API отличается, задайте VITE_API_URL в .env корня PWA перед запуском Vite и добавьте origin frontend в TRUSTED_ORIGINS. Production-сборка обращается к /api на своём origin.

| Метод | Путь | Назначение |
| --- | --- | --- |
| GET | /api/health | Проверка HTTP-процесса |
| POST | /api/auth/sign-up/email | Регистрация. JSON с name, email, password (12–128 символов) |
| POST | /api/auth/sign-in/email | Вход. JSON с email, password и необязательным rememberMe |
| POST | /api/auth/sign-out | Выход и удаление сессионной cookie |
| GET | /api/me, /api/auth/get-session | Текущий пользователь |
| GET | /api/dictionary | Общий словарь, доступен без сессии |
| GET, POST | /api/words | Список и создание своих слов |
| GET, PUT, DELETE | /api/words/:id | Чтение, полная замена и удаление своего слова |

Списки поддерживают q, level, category, topic, limit (1–100) и offset и возвращают words и nextOffset. Для записи слова обязательны german, ukrainian, level и category. Темы, примеры и грамматические поля имеют формат словаря PWA. Сервер назначает UUID пользовательским словам. Общий словарь использует неизменённые строковые ID существующих наборов. [Источники и лицензии словаря](../src/word-packs/SOURCES.md)

Запросы к пользовательским словам ограничены идентификатором из сессии и политиками PostgreSQL RLS. Отсутствующее и чужое слово возвращают одинаковый 404.

## Офлайн-синхронизация

- POST /api/sync/push принимает accountId текущей сессии и до 25 операций. Повторный UUID операции возвращает исходную квитанцию.
- GET /api/sync/pull принимает accountId и cursor. Первый курсор — 0. Ответ содержит records, cursor и more. Записи включают версию сервера. Для удалённых слов сохраняется tombstone.
- При конфликте редактирования остаётся первая принятая версия. Удаление имеет приоритет. Отвергнутые варианты сохраняются в квитанциях и доступны для выгрузки на устройстве, отправившем изменение.
- Повторения и завершённые тренировки — неизменяемые события. Повторы запросов не меняют счётчики. Клиент пересчитывает прогресс в порядке серверных версий. Расписание аккаунтов использует UTC, чтобы устройства в разных часовых поясах вычисляли одинаковую дату.
- Миграция 005 переносит существующие слова из исходного REST API в поток синхронизации с их UUID. Изменения через REST API слов также попадают в поток.

См. [Better Auth и PostgreSQL](https://better-auth.com/docs/adapters/postgresql) и [подключение Neon](https://neon.com/docs/connect/connect-from-any-app).
