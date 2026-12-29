# Проверка восстановления локального стенда

## Вход и доступ

Проверьте `docker compose ps keycloak auth-service api-gateway` и [параметры входа](http://127.0.0.1:3000/v1/auth/config). Проверку подписи и прав можно повторить через `bun test tests/e2e/auth.test.ts` на локальном тестовом стенде.

- При `401 UNAUTHENTICATED` получите свежий токен. Сверьте `iss` с `KEYCLOAK_ISSUER`, а `aud` с `stockflow-api`. Убедитесь, что передан access token.
- При `403 FORBIDDEN` или `403 WAREHOUSE_ACCESS_DENIED` проверьте роли клиента и единственную группу пользователя в Keycloak. Для объектов другого склада или продавца сервисы возвращают 404.
- При `503 AUTH_UNAVAILABLE` проверьте доступность `/protocol/openid-connect/certs` относительно `KEYCLOAK_INTERNAL_ISSUER`. Пока публичные ключи есть в кеше, действующие токены могут проходить проверку даже при недоступности Keycloak. Выдача новых токенов требует работающего Keycloak.

## Остановка Kafka

Выполняйте на тестовом стенде с настроенным временем резерва по умолчанию.

```bash
run_id="kafka-$(date +%s)"
docker compose stop kafka
bun tests/chaos/broker-outage.ts before "$run_id"
docker compose up -d --wait kafka
bun tests/chaos/broker-outage.ts after "$run_id"
```

При короткой остановке Inventory сохраняет резерв, а статус в Order сначала остаётся `PENDING`. После возобновления чтения появляются статус `RESERVED` и одно задание. При долгой остановке фоновая сверка может восстановить заказ и задание по снимку Inventory до возвращения Kafka. На панели outbox виден рост возраста неопубликованной записи.

За один проход Outbox отправляет до 50 событий. Пакет разбивается при превышении 768 КиБ по суммарному размеру данных, ключей и заголовков. Более крупное одиночное сообщение отправляется отдельно и должно укладываться в лимит Kafka. Заголовки трассировки остаются у каждого сообщения. Пока брокер подтверждает отправку, блокировка PostgreSQL не даёт другому экземпляру опубликовать следующий пакет той же схемы. Если брокер принял только часть сообщений или процесс остановился до фиксации результата, весь пакет может прийти повторно. Inbox отсекает дубликаты по `eventId`.

## Отмена заказа при недоступности Inventory

Order фиксирует команду в `orders.operation_jobs` и освобождает строку заказа перед HTTP-запросом. После восстановления Inventory обработчик продолжает отмену автоматически. При повторе запроса используйте прежний `Idempotency-Key`. Пока отмена выполняется, конкурирующая команда для того же заказа получает `503 OPERATION_PENDING`. Для заказа с планом перераспределение по истечении резерва откладывается до разрешения отмены.

```sql
select merchant, resource as order_id, key, attempts, next_attempt, last_error,
       payload->'plan'->>'planId' as plan_id
from orders.operation_jobs where kind = 'cancel' order by created_at;
```

В `inventory.commands` для прямой отмены ищите `kind = 'cancel'` по исходному ключу, для распределённой — `kind = 'plan-cancel'` по идентификатору плана. Проверяйте также продавца. При `next_attempt is null` требуется ручной разбор.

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

После сквозных тестов на стенде должны быть резерв и доставленный заказ. CI повторяет оба события с исходными идентификаторами. После чтения следующего сообщения проверяются записи inbox, число заданий и исходящих событий Picking, а также сохранность завершённой сверки Billing.

    docker compose exec -T -e VERIFICATION_DATABASE_URL=postgres://stockflow:stockflow-local@postgres/stockflow inventory-service bun tests/chaos/redelivery.ts

## Сверка после доставки

Выполните запрос от роли `billing`. Время в журнале хранится в миллисекундах Unix.

```sql
select input->>'orderId' as order_id, status, runs, output, error,
       to_timestamp(updated_at / 1000.0) as updated_at
from billing_workflows.instances
where workflow = 'billing.reconcile-delivery'
order by updated_at desc limit 20;
```

Ожидаемый результат — `completed` и `consistent: true` в `output`. При временной недоступности Inventory шаг повторяется. Если процесс завершился с `consistent: false`, сопоставьте строки `GET /v1/invoices/{id}/lines` с операциями в `GET /v1/movements?orderId={id}`. Закрытый счёт автоматически не меняется. Если процесса нет, проверьте публикацию `DELIVERED` в Order и таблицы `billing.deferred_events` и `billing.dead_letters`.

## Сбой Inventory и перезапуск Warehouse

На отдельном тестовом стенде выполните следующий сценарий. Он останавливает Inventory, проверяет HTTP 503 при недоступности или HTTP 504 при таймауте и перезапускает Warehouse. После возвращения Inventory скрипт ожидает движение и принимает товар на другом складе. Только после этого он повторяет отправку с тем же ключом и проверяет отсутствие второго списания.

```bash
run_id="transfer-$(date +%s)"
bun tests/chaos/operation-outage.ts setup "$run_id"
docker compose stop inventory-service
bun tests/chaos/operation-outage.ts interrupt "$run_id"
docker compose restart warehouse-service
docker compose up -d --wait inventory-service
bun tests/chaos/operation-outage.ts verify "$run_id"
```

Следующая проверка создаёт и удаляет собственную временную схему в тестовой БД. Она проверяет отказ пакетной отправки, конкуренцию издателей, доступность строки заказа во время отмены, потерю ответа после коммита, повтор из DLQ, отсутствие задания резервирования и расхождения в остатках и начислениях.

```bash
docker compose exec -T -e VERIFICATION_DATABASE_URL=postgres://stockflow:stockflow-local@postgres/stockflow inventory-service bun tests/chaos/recovery.ts
```

## Как устроены повторы

- В Gateway общий бюджет запроса составляет 30 секунд. Для проверки профиля в Auth отведено до 3 секунд, для внутреннего запроса до 3,5 секунды в пределах оставшегося бюджета. Сервисы передают абсолютный срок в миллисекундах, поэтому часы узлов должны быть синхронизированы.
- В каждом процессе для одного адресата разрешено до 64 одновременных запросов. После пяти последовательных технических ошибок новые обращения приостанавливаются на 5 секунд. Затем допускается один пробный вызов.
- Воркер получает задание на 30 секунд. После остановки процесса другой экземпляр забирает просроченную запись. Завершить её может только владелец текущей аренды. Удаление задания, запись результата и локального документа происходят в одной транзакции.
- Для технических ошибок предусмотрено до 12 попыток на шаг. Пауза с разбросом растёт от 0,5–1 секунды до 30–60 секунд. Более длительный `Retry-After` учитывается до суток. Взаимоблокировки PostgreSQL и ошибки сериализации допускают два дополнительных повтора локальной транзакции. Лимит в три плана распределения учитывается отдельно.
- Невалидное событие сразу попадает в DLQ. При временной ошибке потребитель сохраняет сообщение в `deferred_events`. После исчерпания попыток оно попадает в DLQ с ещё одной локальной попыткой через 15 минут. Успех фиксируется в inbox вместе с изменениями и отметкой `replayed_at`. Старые записи DLQ автоматически не отправляются.

## Как найти остановленную операцию

В метрике `stockflow_state_rows` проверьте значения `operation_pending`, `operation_review`, `deferred_events`, `dead_letters` и `stock_mismatches` соответствующего сервиса. Для Warehouse посмотрите очередь в его схеме. Аналогичные таблицы есть в схемах `packing`, `returns` и `receiving`.

```sql
select merchant, kind, key, resource, created_at, attempts, next_attempt, last_error
from warehouse.operation_jobs order by created_at;

select o.merchant, o.id, o.status, o.reason, j.attempts, j.next_attempt, j.last_error, j.progress
from orders.orders o left join orders.reserve_jobs j on j.order_id=o.id
where o.status in ('PENDING','ALLOCATING','MANUAL_REVIEW') order by o.created_at;
```

У задания на разбор в `operation_jobs` поле `next_attempt` равно NULL. Для `reserve_jobs` используется `infinity`. Проверьте по ключу операции сохранённый результат в `inventory.commands` и движения по документу или заказу. При неопределённом исходе не создавайте новый ключ и не освобождайте товар вслепую. Когда причина устранена и безопасен повтор исходной команды, можно вернуть конкретную запись в очередь. Пример для psql с переменными `merchant`, `kind`, `key` и `order_id` приведён ниже. Выполните только подходящую команду.

```sql
update warehouse.operation_jobs set attempts=0, next_attempt=now()
where merchant=:'merchant' and kind=:'kind' and key=:'key' and next_attempt is null;

with resumed as (
  update orders.reserve_jobs j set attempts=0, next_attempt=now()
  from orders.orders o where j.order_id=o.id and o.merchant=:'merchant'
    and o.id=:'order_id' and o.status='MANUAL_REVIEW'
    and o.reason='RESERVATION_OUTCOME_UNKNOWN' and j.next_attempt='infinity'
  returning j.order_id,j.progress
)
update orders.orders o set status=case when r.progress is null then 'PENDING' else 'ALLOCATING' end,
  reason=null from resumed r where o.id=r.order_id;
```

## Автоматическая сверка

Order выбирает до четырёх заказов за проход с паузой в секунду. Первая проверка запланирована через две минуты, повторная для доставленных заказов через час. Для `PENDING` без задания проверяется наличие прямого резерва или восстанавливается исходная команда. Потерянный контекст распределения в `ALLOCATING` требует ручного разбора. Для активных частей Picking проверяет актуальность плана и версию снимка. Billing добавляет пропущенные строки по идентификатору операции журнала с источником `ledger:<operationId>`. Расхождения в закрытом счёте попадают в лог.

Inventory раз в минуту сравнивает остатки с журналом. Записи в `inventory.stock_mismatches` блокируют новые резервы этой партии в соответствующей ячейке. Количество остаётся без изменений. Проверьте журнал и фактический остаток, разберите причину расхождения. После устранения расхождения следующая сверка автоматически снимает блокировку.

Обновление создаёт очереди при старте сервисов. Автовосстановление команд действует для операций, записанных новой версией. Для старых незавершённых документов без исходной команды нужна отдельная сверка.
