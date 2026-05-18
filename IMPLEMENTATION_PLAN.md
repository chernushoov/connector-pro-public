# Connector Web — План реализации для 1000+ пользователей

**Дата создания:** 2026-01-25
**Обновлено:** 2026-01-25
**Текущая готовность:** ~65% → Цель: 95%
**Развёрнуто на:** https://backuprezerv.vercel.app

---

## СТАТУС: Что уже сделано

| Компонент | Статус |
|-----------|--------|
| DATABASE_URL (Neon PostgreSQL) | ✅ Подключена |
| Prisma schema + миграции | ✅ Применены |
| Seed data (5 workers, 3 employers, 6 jobs) | ✅ Загружены |
| JWT_SECRET (prod) | ✅ На Vercel |
| ADMIN_SECRET (prod) | ✅ На Vercel |
| TWILIO credentials | ✅ Настроены |
| Vercel deploy | ✅ Работает |
| **API /api/workers/nearby** | ✅ Создан |
| **API /api/jobs/open** | ✅ Создан |
| **API /api/worker/stats** | ✅ Создан |
| **API /api/employer/stats** | ✅ Создан |
| **Store подключен к API** | ✅ Обновлен |
| **Главная страница (page.tsx)** | ✅ Без моков |
| **Worker dashboard** | ✅ Загружает данные |
| **Employer dashboard** | ✅ Загружает данные |
| **Profile page** | ✅ Загружает из API |
| **API /api/payments/capture** | ✅ Создан |
| **API /api/payments/refund** | ✅ Создан |
| **Stripe Connect pages** | ✅ Созданы |

---

## ФАЗА 1: КРИТИЧЕСКИЕ БЛОКЕРЫ (Без них запуск невозможен)

### 1.1 Убрать моки из фронтенда — подключить к реальному API ✅ ЧАСТИЧНО ВЫПОЛНЕНО

**Выполнено:**

| Файл | Статус |
|------|--------|
| `src/app/page.tsx` | ✅ Подключен к API |
| `src/app/employer/page.tsx` | ✅ Подключен к API |
| `src/app/worker/page.tsx` | ✅ Подключен к API |
| `src/app/profile/page.tsx` | ✅ Подключен к API |
| `src/store/index.ts` | ✅ Моки убраны, API подключен |

**Осталось (второстепенные страницы):**

| Файл | Что исправить |
|------|---------------|
| `src/app/worker/my-tasks/page.tsx` | Mock tasks → API `/api/worker/matches` |
| `src/app/search/page.tsx` | Mock workers → API поиск |
| `src/app/notifications/page.tsx` | Mock notifications → API |
| `src/app/employer/my-shifts/page.tsx` | Уже использует store, нужно убрать fallback моки |
| `src/app/employer/applicants/page.tsx` | Mock applications → API |
| `src/app/profile/reviews/page.tsx` | Mock reviews → API |

**Созданные API endpoints:**

```
✅ GET  /api/workers/nearby?lat=X&lon=Y&radius=Z     — воркеры рядом
✅ GET  /api/jobs/open?lat=X&lon=Y&radius=Z          — открытые jobs
✅ GET  /api/worker/stats                            — статистика воркера
✅ GET  /api/employer/stats                          — статистика работодателя
```

**Оценка:** ~~2-3 дня~~ **1 день осталось для второстепенных страниц**

---

### 1.2 Исправить авторизацию ✅ ВЫПОЛНЕНО

**Что было сделано:**
1. `QuickRegistration.tsx` переписан — теперь использует `authStore` с реальным API
2. Регистрация теперь сохраняется в БД:
   - OTP отправляется через `/api/auth/send-code` (Twilio)
   - Верификация через `/api/auth/verify` — создаёт Worker в БД
   - Профиль обновляется через `/api/worker/me` (PATCH)
3. `profile/page.tsx` загружает профиль из API

**Старые проблемы (исправлены):**
1. ~~`employer ID = 'current_user'` при создании смены~~ → Middleware передаёт `x-user-id`
2. ~~Регистрация сохраняется только в localStorage~~ → Теперь в БД
3. Auth store использует фейковый login

**Файлы для исправления:**

| Файл | Проблема | Решение |
|------|----------|---------|
| `src/store/index.ts` | `login()` — фейк с setTimeout | Вызывать `/api/auth/verify` |
| `src/store/index.ts` | `finishQuickRegistration()` — только localStorage | Сохранять в БД через API |
| `src/store/authStore.ts` | Дублирует логику | Объединить с основным store |
| `src/app/api/employer/jobs/route.ts` | `employerId` из headers | Проверить что middleware передаёт правильный ID |

**Оценка:** 1 день

---

### 1.3 Настроить Stripe (платежи) ✅ КОД ГОТОВ

**Текущее состояние:** Код полностью готов, нужны только API ключи

**Что сделано:**
1. ✅ `src/services/stripeService.ts` — полная интеграция (hold, capture, refund, Connect)
2. ✅ `src/app/api/payments/create-hold/route.ts` — создание escrow
3. ✅ `src/app/api/payments/capture/route.ts` — release funds к воркеру (НОВЫЙ)
4. ✅ `src/app/api/payments/refund/route.ts` — отмена/возврат (НОВЫЙ)
5. ✅ `src/app/api/payments/webhook/route.ts` — обработка webhooks с верификацией подписи
6. ✅ `src/app/api/worker/stripe-connect/route.ts` — onboarding воркеров
7. ✅ `src/app/worker/stripe-complete/page.tsx` — страница после onboarding (НОВАЯ)
8. ✅ `src/app/worker/stripe-refresh/page.tsx` — обновление ссылки onboarding (НОВАЯ)
9. ✅ `src/app/api/worker/me/route.ts` — добавлен stripeOnboarded статус

**Осталось (конфигурация):**
1. Создать Stripe аккаунт (если нет)
2. Добавить на Vercel:
   - `STRIPE_SECRET_KEY`
   - `STRIPE_PUBLISHABLE_KEY`
   - `STRIPE_WEBHOOK_SECRET`
   - `NEXT_PUBLIC_APP_URL`

**Оценка:** 30 минут (добавить ключи)

---

### 1.4 Обновить локальный .env для разработки

**Проблема:** В `.env` всё ещё dev-значения:
```
JWT_SECRET="dev-secret-change-in-production"
ADMIN_SECRET="dev-admin-secret"
```

**Решение:** Создать `.env.local` с prod-значениями для тестирования, или использовать Vercel CLI для локальной разработки:
```bash
vercel env pull .env.local
```

**Оценка:** 10 минут

---

## ФАЗА 2: ВЫСОКИЙ ПРИОРИТЕТ

### 2.1 Rate-limiting на все эндпоинты ✅ ВЫПОЛНЕНО

**Что сделано:**
1. ✅ Создан `src/lib/rateLimit.ts` — библиотека rate-limiting
2. ✅ Обновлён `src/middleware.ts` — глобальный rate limiter

**Конфигурация лимитов:**
- AUTH: 5 запросов/минуту (строго)
- PAYMENT: 10 запросов/минуту
- WRITE: 30 запросов/минуту
- READ/DEFAULT: 60-100 запросов/минуту

**Исключения из rate-limiting:**
- `/api/payments/webhook` — Stripe webhook
- `/api/system/tick` — Cron job

**Примечание:** Для масштабирования на 1000+ пользователей рекомендуется Upstash Redis

---

### 2.2 CSRF-защита

**Проблема:** Нет CSRF-токенов на формах

**Решение:** Использовать `next-csrf` или кастомную реализацию с токенами в cookies

**Оценка:** 0.5 дня

---

### 2.3 Input validation/sanitization ✅ ВЫПОЛНЕНО

**Что сделано:**
1. ✅ Создан `src/lib/validation.ts` — Zod схемы для всех endpoints
2. ✅ Валидация в `/api/auth/send-code` — проверка телефона
3. ✅ Валидация в `/api/auth/verify` — проверка sessionId, OTP код, userType
4. ✅ Валидация в `/api/payments/capture` и `/api/payments/refund`
5. ✅ Валидация в `/api/worker/me` (PATCH) — name, skills, city

**Защита от:**
- XSS (HTML tags blocked)
- Script injection (javascript: blocked)
- SQL injection (параметризованные запросы Prisma)
- Invalid data types (Zod type checking)
- Overflow attacks (max lengths на всех строках)

---

### 2.4 Реальные уведомления

**Текущее состояние:**
- Firebase FCM настроен в коде
- Push-токены сохраняются в БД
- Но нет реальной отправки при событиях

**Необходимо:**
1. Настроить Firebase (добавить credentials в env)
2. Добавить триггеры уведомлений при:
   - Apply на job
   - Accept/Reject
   - Новый match
   - Платёж

**Файлы:**
- `src/services/firebaseService.ts` — уже есть
- `src/lib/pushNotifications.ts` — уже есть
- Нужно вызывать из orchestrator/API routes

**Оценка:** 1 день

---

### 2.5 Админ-панель — реальные данные

**Проблема:** Все данные в админке — моки

**Файлы для исправления:**
- `src/app/api/admin/dashboard/route.ts` — подсчёт из БД (частично работает)
- `src/app/api/admin/users/route.ts` — список из БД (работает)
- Фронтенд админки — проверить что подключается к API

**Оценка:** 0.5 дня

---

### 2.6 Статистика воркера/работодателя — реальные данные

**Проблема:** `totalEarned: 28500`, `totalPaid: 125000` — хардкод

**Решение:**
1. Создать API `/api/worker/stats` и `/api/employer/stats`
2. Подсчитывать из таблиц `Match`, `Escrow`
3. Вызывать в store вместо хардкода

**Оценка:** 0.5 дня

---

### 2.7 Загрузка файлов — хранилище

**Проблема:** Фото профиля = Base64 в localStorage

**Решение:**
1. Настроить Supabase Storage ИЛИ Vercel Blob
2. Создать API `/api/upload`
3. Сохранять URL в профиле

**Оценка:** 1 день

---

## ФАЗА 3: СРЕДНИЙ ПРИОРИТЕТ

### 3.1 Тесты

**Текущее состояние:** 0 тестов

**Необходимо:**
- Unit тесты для FSM (matchFsm, escrowFsm)
- Integration тесты для API routes
- E2E тесты для критических флоу (регистрация, создание job, apply)

**Технологии:** Jest + React Testing Library + Playwright

**Оценка:** 3-5 дней

---

### 3.2 Пагинация

**Проблема:** Списки воркеров/jobs не пагинированы

**Решение:** Добавить `?page=X&limit=Y` в API и фронтенд

**Оценка:** 0.5 дня

---

### 3.3 AI-модерация

**Проблема:** OpenAI ключ пустой

**Решение:**
1. Получить OpenAI API key
2. Модерация описаний jobs
3. AI-проверка фото

**Оценка:** 1 день

---

### 3.4 Логирование

**Текущее состояние:** `AuditEvent` таблица есть, но не все события логируются

**Решение:** Добавить логирование во все критические операции

**Оценка:** 0.5 дня

---

### 3.5 Stripe webhook verification ✅ УЖЕ СДЕЛАНО

**Статус:** Верификация подписи уже реализована в `src/app/api/payments/webhook/route.ts`

```typescript
event = stripe.webhooks.constructEvent(body, sig, endpointSecret);
```

---

## ФАЗА 4: НИЗКИЙ ПРИОРИТЕТ

- Push-уведомления (требует Firebase)
- AI-саппорт чат (требует OpenAI)
- Analytics dashboard (требует данных)
- Мониторинг производительности (Sentry уже настроен частично)

---

## ПЛАН РАБОТЫ (Рекомендуемый порядок)

### Неделя 1: Критические блокеры

| День | Задача |
|------|--------|
| 1 | Убрать моки из главной страницы, создать API `/api/workers/nearby`, `/api/jobs/open` |
| 2 | Убрать моки из worker dashboard, employer dashboard |
| 3 | Исправить авторизацию — регистрация в БД, правильный employer ID |
| 4 | Настроить Stripe (ключи, webhooks) |
| 5 | Тестирование полного флоу: регистрация → создание job → apply → payment |

### Неделя 2: Высокий приоритет

| День | Задача |
|------|--------|
| 1 | Rate-limiting + CSRF |
| 2 | Input validation |
| 3 | Уведомления (Firebase setup) |
| 4 | Админка с реальными данными |
| 5 | Статистика + загрузка файлов |

### Неделя 3: Стабилизация

| День | Задача |
|------|--------|
| 1-3 | Тесты (unit + integration) |
| 4 | Пагинация + логирование |
| 5 | Финальное тестирование, исправление багов |

---

## ТЕХНИЧЕСКИЕ ДЕТАЛИ

### Существующие API routes (работают с БД):

```
POST /api/auth/send-code        ✅ Twilio OTP
POST /api/auth/verify           ✅ JWT выдача
GET  /api/worker/me             ✅ Профиль воркера
PATCH /api/worker/me            ✅ Обновление профиля
GET  /api/employer/jobs         ✅ Jobs работодателя
POST /api/employer/jobs         ✅ Создание job
GET  /api/match/[id]            ✅ Получение match
POST /api/match/[id]            ✅ Actions (OBSERVE/LOCK/etc)
POST /api/payments/create-hold  ✅ Escrow (требует Stripe)
POST /api/payments/webhook      ✅ Stripe webhook
GET  /api/admin/*               ✅ Admin endpoints
```

### Нужно создать:

```
GET  /api/workers/nearby        ✅ Создан
GET  /api/jobs/open             ✅ Создан
GET  /api/worker/stats          ✅ Создан
GET  /api/employer/stats        ✅ Создан
POST /api/payments/capture      ✅ Создан
POST /api/payments/refund       ✅ Создан
GET  /api/worker/matches        🔴 Мои матчи
POST /api/upload                🔴 Загрузка файлов
```

---

## ОЦЕНКА ТРУДОЗАТРАТ

| Фаза | Оценка |
|------|--------|
| Фаза 1: Блокеры | 5-7 дней |
| Фаза 2: Высокий приоритет | 5 дней |
| Фаза 3: Средний приоритет | 5-7 дней |
| Фаза 4: Низкий приоритет | 3-5 дней |
| **Всего** | **18-24 дня** |

---

## СЛЕДУЮЩИЙ ШАГ

Начать с **Фазы 1.1** — убрать моки из главной страницы и создать недостающие API endpoints.

Команда для старта:
```bash
cd /Users/alexey/Desktop/финал/Connector/connector-web/backup_rezerv
code .
```
