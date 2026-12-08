# Развёртывание Deutsch PWA

## 1. Домен и секреты

Выберите постоянный HTTPS-origin приложения в Vercel, например `https://deutsch.example.com` или основной домен проекта Vercel. URL вводятся целиком, без пути и завершающего слеша. Сгенерируйте два независимых секрета командой ниже, запустив её дважды. Один используется только Better Auth, другой одинаков на Render и Vercel.

```sh
node -e "console.log(require('node:crypto').randomBytes(32).toString('base64url'))"
```

## 2. Render и Neon

Создайте Blueprint из корневого [render.yaml](render.yaml). Он использует Node 24, корень `server/`, проверку `/api/health` и план Free. Команда запуска применяет миграции перед стартом API. Параметр PORT предоставляет Render. [Render Blueprint](https://render.com/docs/blueprint-spec)

Укажите переменные в настройках Render.

| Имя | Значение |
| --- | --- |
| `DATABASE_URL` | Строка существующей Neon PostgreSQL из Connect. Поддерживаются direct и pooled URL |
| `MIGRATION_DATABASE_URL` | Необязательная прямая строка Neon с правами DDL. Если переменная пустая, используется DATABASE_URL |

Стандартный Neon URL с `sslmode=require` автоматически приводится к `verify-full` с проверкой сертификата и имени сервера. Параметр `channel_binding` сохраняется. В production сервер читает переменные Render без загрузки локального .env.
| `BETTER_AUTH_URL` | Постоянный HTTPS-origin frontend |
| `BETTER_AUTH_SECRET` | Первый сгенерированный секрет |
| `DEPLOY_PROXY_SECRET` | Второй сгенерированный секрет |

Оставьте `TRUSTED_ORIGINS` пустым, а `TRUST_PROXY_HOPS` равным 0. Приложение берёт IP клиента из аутентифицированного запроса Vercel. Для базы с отдельными ролями роль приложения должна иметь доступ к таблицам и последовательностям и работать без BYPASSRLS. Перед первым production-применением миграций проверьте, что выбрана нужная ветка Neon. [Подключение Neon](https://neon.com/docs/connect/connect-from-any-app)

## 3. Vercel

Импортируйте тот же Git-репозиторий с корнем проекта в `./`. Настройки Vite, сборка и прокси описаны в [vercel.json](vercel.json). В окружении **Production** Vercel задайте только следующие переменные.

| Имя | Значение |
| --- | --- |
| `PRODUCTION_APP_ORIGIN` | Тот же origin, что BETTER_AUTH_URL на Render |
| `RENDER_API_ORIGIN` | HTTPS-origin сервиса Render, без /api |
| `DEPLOY_PROXY_SECRET` | Тот же секрет прокси, что на Render |

Передавайте секреты через настройки платформ. Переменные VITE_ доступны клиентскому коду. Preview-домены не принимают production-сессии. Публичный `/api/health` проверяет процесс, остальные маршруты Render требуют аутентифицированного прокси. [Vercel Routing](https://vercel.com/docs/routing/rewrites)

## 4. Проверка после публикации

- Откройте `/api/health`, затем вкладки «Налаштування» и «Навчання» напрямую. Перед входом `/api/me` должен вернуть 401.
- На тестовом аккаунте проверьте регистрацию, вход и выход. В DevTools проверьте `Secure`, `HttpOnly`, `SameSite=Lax`, `Path=/` и отсутствие `Domain` у cookie. Ответы API должны содержать `Cache-Control: private, no-store`. [Better Auth](https://better-auth.com/docs/reference/security)
- Установите PWA на iPhone через «На екран “Початок”». Проверьте отступы в портретной и альбомной ориентации. Отключите сеть после первого запуска, измените слово, перезагрузите PWA в той же сессии и включите сеть. Очередь должна обработаться, а приватные API-запросы должны отсутствовать в Cache Storage. При следующем выпуске проверьте, что новый service worker активируется. [Apple Safe Area](https://developer.apple.com/news/?id=11132017a)

В staging и production используйте постоянный origin для каждого окружения. IndexedDB и установка PWA привязаны к домену, поэтому локальный офлайн-прогресс прежнего домена открывается на нём же.
