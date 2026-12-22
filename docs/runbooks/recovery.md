# Проверка восстановления локального стенда

## Остановка Kafka

Выполняйте на тестовом стенде с настроенным временем резерва по умолчанию.

```bash
run_id="kafka-$(date +%s)"
docker compose stop kafka
bun tests/chaos/broker-outage.ts before "$run_id"
docker compose up -d --wait kafka
bun tests/chaos/broker-outage.ts after "$run_id"
```

Во время остановки Inventory сохраняет резерв, а статус в Order остаётся `PENDING`. После возобновления чтения появляются статус `RESERVED` и одно задание. На панели outbox виден рост возраста неопубликованной записи.

## Истечение резерва и начало сборки

```bash
RESERVATION_TTL_SECONDS=4 docker compose up -d --wait inventory-service
bun tests/chaos/expiry.ts
docker compose up -d --wait inventory-service
```

Скрипт оставляет один заказ без сборщика и посылает команду начала сборки для другого рядом с дедлайном. Для спорного заказа допустим один из состоявшихся переходов, `PICKING` или `EXPIRED`. Количество доступных единиц учитывает фактический исход.

## DLQ и зависшие операции

Сведения о сообщениях хранятся в `dead_letters` схемы подписчика. Используйте `id`, `error` и `received_at` для разбора. После устранения причины повторите событие из контейнера подписчика с его первоначальным `eventId`.

```bash
docker compose exec order-service bun tools/cli/index.ts event replay <event-id>
```

Проверяйте `stockflow_outbox_oldest_seconds` и очередь `outbox_pending` после восстановления брокера. Длительное состояние `PENDING` при доступной Kafka требует проверки задания в `orders.reserve_jobs` и логов Order по `orderId`. Если обнаружено физическое расхождение, получите открытые пересчёты через `GET /v1/recounts` под начальником смены. После осмотра ячейки передайте фактически найденное количество через `POST /v1/recounts/{id}/complete`. Соответствующие корректировки останутся в журнале.

```bash
bun run stockflow inventory reconcile --warehouse WH-MSK-01 --merchant M-01
bun run stockflow inventory reconcile --warehouse WH-MSK-01 --merchant M-02
```

## Повторная доставка сохранённого события

CI публикует копию ранее сохранённого события с тем же идентификатором. После подтверждения чтения следующего сообщения проверяются запись inbox, число заданий и число исходящих событий Picking.

    docker compose exec -T -e VERIFICATION_DATABASE_URL=postgres://stockflow:stockflow-local@postgres/stockflow inventory-service bun tests/chaos/redelivery.ts
