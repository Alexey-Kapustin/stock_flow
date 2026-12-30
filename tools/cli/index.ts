#!/usr/bin/env bun
import { database } from "@configuration/database";
import { pickingTaskId, type Role, roles } from "@contracts";
import { replay } from "@messaging";
import { load, simulate } from "@simulator";
import { partialReturn } from "@simulator/network";
import { compete } from "@simulator/replan";
import { routeReport } from "@simulator/route-report";
import { client, optionalResource, type Tenant } from "@testing/client";
import { token } from "@testing/token";
import { Command, Option } from "commander";

const program = new Command()
  .name("stockflow")
  .addOption(new Option("--merchant <id>").choices(["M-01", "M-02"]).default("M-01"))
  .showHelpAfterError();
const api = () => client(program.opts<{ merchant: Tenant }>().merchant);
const print = (value: unknown) => console.log(JSON.stringify(value, null, 2));

program
  .command("auth")
  .command("token")
  .description("Print a short-lived access token for a local demo account")
  .addOption(new Option("--role <role>").choices(roles.options).default("merchant"))
  .option("--warehouse <warehouse-id>")
  .action(async ({ role, warehouse }: { role: Role; warehouse?: string }) => {
    console.log(await token(program.opts<{ merchant: Tenant }>().merchant, role, warehouse));
  });

const scenarios = [
  "single-order",
  "lost-scan-response",
  "partial-return",
  "split-order-replan",
  "load",
  "picking-route",
] as const;
type Simulation = {
  scenario: (typeof scenarios)[number];
  seed: number;
  orders: number;
  concurrency: number;
  warehouse: string;
};

program
  .command("simulate")
  .addOption(new Option("--scenario <name>").choices(scenarios).default("single-order"))
  .option("--seed <number>", "random seed", Number, 1042)
  .option("--orders <number>", "number of orders for load or picking-route", Number, 100)
  .option("--warehouse <warehouse-id>", "warehouse for picking-route", "WH-MSK-01")
  .option("--concurrency <number>", "parallel orders", Number, 16)
  .action(async ({ scenario, seed, orders, concurrency, warehouse }: Simulation) => {
    if (scenario === "picking-route") print(await routeReport(api(), warehouse, seed, orders));
    else if (scenario === "split-order-replan") print(await compete(seed));
    else if (scenario === "partial-return") print(await partialReturn(seed));
    else if (scenario === "load") print(await load(seed, orders, concurrency));
    else print(await simulate(scenario, seed));
  });

program
  .command("warehouse")
  .command("status <warehouse-id>")
  .action(async (id: string) => {
    const warehouse = encodeURIComponent(id);
    print({
      warehouse: await api().get("warehouse", `/v1/warehouses/${warehouse}`),
      inventory: await api().get("inventory", `/v1/inventory?warehouseId=${warehouse}`),
    });
  });

program
  .command("order")
  .command("trace <order-id>")
  .action(async (id: string) => {
    const orderId = encodeURIComponent(id);
    const tenant = api();
    const order = await tenant.get<{ shipments: { taskId: string }[] }>("orders", `/v1/orders/${orderId}`);
    const movements = await tenant.get("inventory", `/v1/movements?orderId=${orderId}`);
    const ids = order.shipments.length ? order.shipments.map((s) => s.taskId) : [pickingTaskId(id)];
    const tasks = await Promise.all(
      ids.map((taskId) => optionalResource(() => tenant.get("fulfillment", `/v1/tasks/${encodeURIComponent(taskId)}`))),
    );
    print({ order, tasks, movements });
  });

program
  .command("inventory")
  .command("reconcile")
  .requiredOption("--warehouse <warehouse-id>")
  .action(async ({ warehouse }: { warehouse: string }) => {
    const result = await api().get<{ consistent: boolean }>(
      "inventory",
      `/v1/inventory/reconcile?warehouseId=${encodeURIComponent(warehouse)}`,
    );
    if (!result.consistent) process.exitCode = 1;
    print(result);
  });

program
  .command("event")
  .command("replay <event-id>")
  .action(async (eventId: string) => {
    const db = await database().initialize();
    try {
      if (!(await replay(db, eventId))) throw Error("No replayable event with this ID");
      print({ eventId, replayQueued: true });
    } finally {
      await db.destroy();
    }
  });

try {
  if (Bun.argv.length === 2) program.outputHelp();
  else await program.parseAsync(Bun.argv);
} catch (error) {
  console.error(error instanceof Error ? error.message : String(error));
  process.exitCode = 1;
}
