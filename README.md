# StockFlow

Локальный прототип складской платформы на Bun, NestJS, Fastify, PostgreSQL и Kafka. Запускаются 13 предметных сервисов и API Gateway. [Спецификация](StockFlow.md) описывает также целевую инфраструктуру и функции, которые ещё предстоит реализовать.

## Запуск

```bash
bun install --frozen-lockfile
docker compose up -d --build --wait
bun run stockflow simulate --scenario single-order --seed 1042
bun run stockflow simulate --scenario partial-return --seed 1042
bun run stockflow simulate --scenario split-order-replan --seed 1042
```

При переходе с версии из четырёх сервисов остановите старый контейнер `stockflow-fulfillment-service-1`, если он ещё занимает порт 3004. Схема `fulfillment` и её данные используются Picking. Контейнер `provision` создаёт роли, схемы и при первом обновлении копирует прежние документы приёмки вместе с ключами идемпотентности. Именованные тома PostgreSQL и Kafka сохраняются.

Запускайте демонстрации на чистом стенде. Сценарий `partial-return` размещает по две мыши в Туле и Калуге, отгружает две посылки, проверяет повторные события доставки, возвращает одну мышь через карантин и сверяет счёт с журналом. Для разбиения нужны распределённые остатки `MS-01` у `M-01`. В `split-order-replan` два заказа конкурируют за одну единицу `DEMO-B` в Москве. При пересечении планов проигравший заказ освобождает резерв в Калуге и выбирает Тулу вместо Москвы. Порядок выполнения конкурентных запросов зависит от среды. CLI сообщает, если гонка не воспроизвелась. Детерминированная проверка компенсации есть в `tests/unit/network.test.ts`.

Отчёты симулятора лежат в `runs/`. Трассировка заказа объединяет все задания и движения по общему идентификатору.

```bash
bun run stockflow simulate --scenario lost-scan-response --seed 1043
bun run stockflow order trace <order-id>
bun run stockflow warehouse status WH-MSK-01
bun run stockflow inventory reconcile --warehouse WH-MSK-01
```

## API

Основной адрес `http://127.0.0.1:3000`. Порты 3001–3004 также ведут в Gateway, чтобы сохранить старые адреса клиентов. [Сводный OpenAPI](http://127.0.0.1:3000/docs-json) · [Grafana](http://127.0.0.1:3005/d/stockflow) · [Prometheus](http://127.0.0.1:9090/targets) · [Jaeger](http://127.0.0.1:16686).

Авторизация продавца в Compose — `Authorization: Bearer stockflow-m-01-merchant`. Роли сотрудников — `receiver`, `picker`, `packer`, `supervisor`. Например, `stockflow-m-01-picker` работает в Москве, `stockflow-m-01-picker-wh-tul-01` в Туле, `stockflow-m-01-picker-wh-klg-01` в Калуге. У `M-02` отдельные ключи. Для команд нужен заголовок `Idempotency-Key`. Повтор с изменённым содержимым даёт HTTP 409.

```bash
curl -X POST http://127.0.0.1:3000/v1/orders \
  -H 'Authorization: Bearer stockflow-m-01-merchant' \
  -H 'Idempotency-Key: demo-order-1042' -H 'Content-Type: application/json' \
  -d '{"externalOrderId":"SHOP-1042","destination":{"city":"Москва","pickupPointId":"PVZ-042"},"allowSplit":true,"items":[{"sku":"KB-01","quantity":2}]}'
```

Заказ получает `202 PENDING`. Проверяйте `statusUrl`. Без `warehouseId` планировщик допускает разбиение по умолчанию, учитывает `shipBy` и выбирает минимальную сумму тарифов. `allowSplit: false` требует единственный склад. Явный `warehouseId` включает прежний сценарий прямого резерва без расчёта тарифа и срока.

| Операция | Назначение |
|---|---|
| `GET /v1/me`, `GET /v1/products`, `GET /v1/warehouses` | Права, товары, тарифы и сроки |
| `POST /v1/receipts`, `POST /v1/receipts/{id}/putaway` | Приёмка, контроль качества и размещение |
| `POST /v1/transfers`, `POST /v1/transfers/{id}/receive` | Поля `from, to, location, sku, lot, quantity`. Принимается фактическое `quantity`. Документ `receiptId` для размещения появляется после обработки события |
| `GET /v1/orders/{id}/shipments`, `GET /v1/orders/manual-review` | Части заказа и очередь ручного разбора |
| `GET /v1/tasks/{id}/route` | Порядок обхода ячеек и длина пути |
| `POST /v1/tasks/{id}/claim`, `POST /v1/tasks/{id}/scans/sync` | Для автономной работы укажите `offline: true` при назначении. Передайте `assignmentVersion` и `scans` с `sequence` от 1 в пакете |
| `GET /v1/tasks/{id}/conflicts`, `GET /v1/recounts` | Разбор конфликтов и спорных остатков начальником смены |
| `POST /v1/shipments/{id}/pack`, `POST /v1/shipments/{id}/dispatch` | Упаковка на `DOCK-2`, необязательный `measuredWeight` в граммах и передача `virtual-carrier` |
| `POST /v1/shipments/{id}/tracking` | Начальник смены имитирует событие `eventId, carrier, status` со статусом `IN_TRANSIT` или `DELIVERED` |
| `POST /v1/returns`, `POST /v1/returns/{id}/inspection` | `shipmentId, sku, quantity` и решение `RESTOCK` или `WRITE_OFF` |
| `GET /v1/invoices/{id}/lines`, `POST /v1/invoices/{id}/close` | Для демо ID счёта совпадает с ID заказа. Суммы в копейках. Закрывайте после всех возвратов |
| `GET /v1/analytics/orders` | Число заказов по статусам продавца |

## Как читать код

У каждого приложения есть `main.ts` для запуска и `app.module.ts` для регистрации контроллеров и провайдеров NestJS. Зависимости передаются через конструкторы с `@Inject`. Общий [RuntimeModule](packages/configuration/runtime.module.ts) предоставляет имя сервиса и подключение к базе приложения, если она нужна.

Пример пути запроса в [Order](apps/order-service) можно проследить от [OrdersController](apps/order-service/controllers/orders.controller.ts) через [OrdersService](apps/order-service/services/orders.service.ts) до [OrdersRepository](apps/order-service/repositories/orders.repository.ts). Контроллеры проверяют входные данные и права, сервисы выполняют операции, репозитории обращаются к PostgreSQL. В `clients/` находятся HTTP-клиенты соседних сервисов, в `workers/` фоновые задачи. Правила предметной области вынесены в `models/`, общие алгоритмы в `algorithms/`.

События Kafka принимает [EventsController](packages/messaging/events.controller.ts) через `@EventPattern` из `@nestjs/microservices`. [InboxService](packages/messaging/inbox.service.ts) проверяет событие и вызывает обработчик конкретного приложения в той же транзакции, где фиксирует идентификатор события. [OutboxService](packages/messaging/outbox.service.ts) публикует через KafkaJS пакеты до 50 событий и отмечает их отправленными после подтверждения брокера. При повторной доставке сохраняется исходный `eventId`. Синхронные запросы остаются на HTTP.

Подробнее о [границах сервисов и распределении заказов](docs/adr/001-service-boundaries.md).

## Восстановление операций

Приёмка, размещение, перемещения, упаковка, возвраты и отмена заказа сохраняют команду в PostgreSQL перед вызовом, который меняет остатки. Если сервис перезапустился или ответ потерян, [фоновый обработчик](packages/resilience/jobs.ts) продолжит работу с тем же ключом. После ошибки сети или HTTP 503 повторяйте исходную команду с прежними телом и `Idempotency-Key`. Для уже выполняющейся операции возможен ответ `503 OPERATION_PENDING` с `Retry-After`. Новый ключ может означать новую операцию.

[Политика HTTP](packages/resilience/policy.ts) ограничивает параллелизм отдельно для каждой зависимости и передаёт оставшийся бюджет времени. [Сверка заказов](apps/order-service/workers/reconciliation.ts) восстанавливает пропущенные изменения резерва, задания Picking и недостающие начисления открытых счетов. Inventory сверяет журнал с остатками и исключает спорные партии из новых резервов. [Порядок разбора ошибок и проверки восстановления](docs/runbooks/recovery.md).

## Проверки

```bash
bun run build
bun run typecheck
bun test tests/unit
bun test tests/e2e
```

Запускайте сквозные тесты на чистой базе отдельно от демонстраций. В наборе есть 1 000 конкурентных заказов на 10 единиц товара, изоляция продавцов и складов, потеря ответа, недостача, отмены, доставка, возвраты, сверка счёта и частичная приёмка перемещения. Дополнительно доступны [проверки восстановления](docs/runbooks/recovery.md) и [нагрузочные эксперименты](docs/benchmarks/local.md).

## Границы прототипа

Сервисы общаются по HTTP и Kafka. Аналитика использует PostgreSQL. Identity работает с настроенными ключами, Catalog и карта складов заполняются миграциями. Используются три склада, фиксированные тарифы, прямоугольная карта проходов, один тип коробки и виртуальный перевозчик. Адрес сохраняется в заказе. Динамические тарифы по адресу и загрузке, печать этикеток, управление договорами, серийные номера, волны сборки, полноценные расчётные периоды и общий стенд Kubernetes остаются в плане. Демо-ключи и пароли Compose предназначены только для локального запуска.
