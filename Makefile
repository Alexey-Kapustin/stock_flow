.DEFAULT_GOAL := help

BUN ?= bun
COMPOSE ?= docker compose
SCENARIO ?= single-order
SEED ?= 1042

.PHONY: help install build typecheck lint format check test test-unit test-e2e \
	up down restart logs ps clean clean-volumes simulate simulate-partial-return \
	simulate-split-replan simulate-load trace warehouse-status reconcile \
	chaos-outage chaos-redelivery chaos-expiry ci

help: ## Показать список целей
	@awk 'BEGIN {FS = ":.*## "; printf "Usage: make <target>\n\n"} /^[a-zA-Z_-]+:.*## / {printf "  %-24s %s\n", $$1, $$2}' $(MAKEFILE_LIST)

install: ## Установить зависимости
	$(BUN) install --frozen-lockfile

build: ## Собрать проект
	$(BUN) run build

typecheck: ## Проверить типы
	$(BUN) run typecheck

lint: ## Проверить код линтером
	$(BUN) run lint

format: ## Отформатировать код
	$(BUN) run format

check: ## Проверить и исправить форматирование
	$(BUN) run check

test: test-unit ## Запустить unit-тесты

test-unit: ## Запустить unit-тесты
	$(BUN) test tests/unit

test-e2e: ## Запустить e2e-тесты (нужен поднятый стенд)
	$(BUN) test tests/e2e

up: ## Собрать и запустить локальный стенд
	$(COMPOSE) up -d --build --wait

down: ## Остановить стенд
	$(COMPOSE) down

restart: ## Перезапустить стенд
	$(MAKE) down
	$(MAKE) up

logs: ## Показать логи контейнеров
	$(COMPOSE) logs --tail=100

ps: ## Показать статус контейнеров
	$(COMPOSE) ps

clean: down ## Остановить стенд и удалить контейнеры
	$(COMPOSE) rm -f

clean-volumes: ## Остановить стенд и удалить тома (данные будут потеряны)
	$(COMPOSE) down -v

simulate: ## Запустить сценарий симулятора (SCENARIO, SEED)
	$(BUN) run stockflow simulate --scenario $(SCENARIO) --seed $(SEED)

simulate-partial-return: ## Симуляция частичного возврата
	$(BUN) run stockflow simulate --scenario partial-return --seed $(SEED)

simulate-split-replan: ## Симуляция разбиения и перепланирования
	$(BUN) run stockflow simulate --scenario split-order-replan --seed $(SEED)

simulate-load: ## Нагрузочная симуляция (ORDERS, CONCURRENCY)
	$(BUN) run stockflow simulate --scenario load --seed $(SEED) --orders $(or $(ORDERS),200) --concurrency $(or $(CONCURRENCY),16)

trace: ## Трассировка заказа (ORDER_ID)
	@test -n "$(ORDER_ID)" || (echo "Укажите ORDER_ID=..." && exit 1)
	$(BUN) run stockflow order trace $(ORDER_ID)

warehouse-status: ## Статус склада (WAREHOUSE)
	$(BUN) run stockflow warehouse status $(or $(WAREHOUSE),WH-MSK-01)

reconcile: ## Сверка остатков склада (WAREHOUSE)
	$(BUN) run stockflow inventory reconcile --warehouse $(or $(WAREHOUSE),WH-MSK-01)

chaos-outage: ## Проверка недоступности Kafka (RUN_ID)
	@run_id="$(or $(RUN_ID),chaos-$$(date +%s))"; \
	trap '$(COMPOSE) up -d kafka' EXIT; \
	$(COMPOSE) stop kafka; \
	$(BUN) tests/chaos/broker-outage.ts before "$$run_id" && \
	$(COMPOSE) up -d --wait kafka && \
	$(BUN) tests/chaos/broker-outage.ts after "$$run_id"

chaos-redelivery: ## Проверка повторной доставки события
	$(COMPOSE) exec -T -e VERIFICATION_DATABASE_URL=postgres://stockflow:stockflow-local@postgres/stockflow inventory-service $(BUN) tests/chaos/redelivery.ts

chaos-expiry: ## Проверка истечения резерва
	RESERVATION_TTL_SECONDS=4 $(COMPOSE) up -d --wait inventory-service
	$(BUN) tests/chaos/expiry.ts
	$(COMPOSE) up -d --wait inventory-service

ci: install lint build typecheck test-unit ## Локальный аналог CI без e2e и chaos
