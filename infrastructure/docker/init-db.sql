REVOKE CREATE ON SCHEMA public FROM PUBLIC;
CREATE ROLE warehouse LOGIN PASSWORD 'warehouse-local';
CREATE ROLE inventory LOGIN PASSWORD 'inventory-local';
CREATE ROLE orders LOGIN PASSWORD 'orders-local';
CREATE ROLE fulfillment LOGIN PASSWORD 'fulfillment-local';
CREATE SCHEMA warehouse AUTHORIZATION warehouse;
CREATE SCHEMA inventory AUTHORIZATION inventory;
CREATE SCHEMA orders AUTHORIZATION orders;
CREATE SCHEMA fulfillment AUTHORIZATION fulfillment;
