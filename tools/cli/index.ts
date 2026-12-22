#!/usr/bin/env bun
import { parseArgs } from "node:util";
import { database } from "../../packages/configuration/database";
import { pickingTaskId } from "../../packages/contracts";
import { replay } from "../../packages/messaging";
import { ApiError, client, type Tenant } from "../../packages/testing/client";
import { load, simulate } from "../warehouse-simulator";
import { partialReturn } from "../warehouse-simulator/network";
import { compete } from "../warehouse-simulator/replan";

const { values, positionals } = parseArgs({
  args: Bun.argv.slice(2),
  allowPositionals: true,
  options: {
    scenario: { type: "string", default: "single-order" },
    seed: { type: "string", default: "1042" },
    warehouse: { type: "string" },
    merchant: { type: "string", default: "M-01" },
    orders: { type: "string", default: "100" },
    concurrency: { type: "string", default: "16" },
    help: { type: "boolean" },
  },
});

async function main() {
  const [command, subcommand, value] = positionals;
  if (values.help || !command) {
    console.log(`stockflow simulate --scenario single-order|lost-scan-response|partial-return|split-order-replan|load --seed 1042
stockflow warehouse status WH-MSK-01 [--merchant M-01]
stockflow order trace <order-id> [--merchant M-01]
stockflow inventory reconcile --warehouse WH-MSK-01 [--merchant M-01]
stockflow event replay <event-id>`);
    return;
  }
  if (values.merchant !== "M-01" && values.merchant !== "M-02") throw Error("Unknown demo merchant");
  const api = client(values.merchant as Tenant);
  switch (command) {
    case "simulate": {
      const seed = Number(values.seed);
      if (values.scenario === "split-order-replan") return compete(seed);
      if (values.scenario === "partial-return") return partialReturn(seed);
      if (values.scenario === "load") return load(seed, Number(values.orders), Number(values.concurrency));
      if (values.scenario !== "single-order" && values.scenario !== "lost-scan-response")
        throw Error("Unknown scenario");
      return simulate(values.scenario, seed);
    }
    case "warehouse":
      if (subcommand === "status" && value)
        return {
          warehouse: await api.get("warehouse", `/v1/warehouses/${encodeURIComponent(value)}`),
          inventory: await api.get("inventory", `/v1/inventory?warehouseId=${encodeURIComponent(value)}`),
        };
      break;
    case "order":
      if (subcommand === "trace" && value) {
        const order = await api.get<{ shipments: { taskId: string }[] }>(
          "orders",
          `/v1/orders/${encodeURIComponent(value)}`,
        );
        const movements = await api.get("inventory", `/v1/movements?orderId=${encodeURIComponent(value)}`);
        const ids = order.shipments.length ? order.shipments.map((s) => s.taskId) : [pickingTaskId(value)];
        const tasks = await Promise.all(
          ids.map(async (id) => {
            try {
              return await api.get("fulfillment", `/v1/tasks/${encodeURIComponent(id)}`);
            } catch (error) {
              if (!(error instanceof ApiError && error.status === 404)) throw error;
              return null;
            }
          }),
        );
        return { order, tasks, movements };
      }
      break;
    case "inventory":
      if (subcommand === "reconcile" && values.warehouse) {
        const result = await api.get<{ consistent: boolean }>(
          "inventory",
          `/v1/inventory/reconcile?warehouseId=${encodeURIComponent(values.warehouse)}`,
        );
        if (!result.consistent) process.exitCode = 1;
        return result;
      }
      break;
    case "event":
      if (subcommand === "replay" && value) {
        const db = database();
        try {
          if (!(await replay(db, value))) throw Error("No replayable event with this ID");
          return { eventId: value, replayQueued: true };
        } finally {
          await db.destroy();
        }
      }
      break;
  }
  throw Error("Unknown command or missing arguments. Use --help.");
}

try {
  const result = await main();
  if (result) console.log(JSON.stringify(result, null, 2));
} catch (error) {
  console.error(error instanceof Error ? error.message : String(error));
  process.exitCode = 1;
}
