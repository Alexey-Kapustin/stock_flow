import { expect, test } from "bun:test";
import { Failure } from "@configuration/errors";
import { jobActor } from "@resilience/jobs";
import {
  DependencyGuard,
  deadline,
  delayMs,
  guarded,
  permanent,
  retryAfter,
  retryTransaction,
} from "@resilience/policy";

test("one dependency cannot consume another dependency's slots", async () => {
  const busy = new DependencyGuard(1),
    other = new DependencyGuard(1);
  let release!: () => void;
  const held = busy.run(
    () =>
      new Promise<void>((resolve) => {
        release = resolve;
      }),
  );
  await expect(busy.run(async () => 1)).rejects.toThrow("DEPENDENCY_BUSY");
  expect(await other.run(async () => 2)).toBe(2);
  release();
  await held;
  expect(await busy.run(async () => 3)).toBe(3);
});

test("breaker opens on outages, ignores business conflicts and permits only one recovery probe", async () => {
  const guard = new DependencyGuard(1, 1, 25);
  await expect(
    guard.run(async () => {
      throw new Failure(409, "CONFLICT");
    }),
  ).rejects.toThrow("CONFLICT");
  await expect(
    guard.run(async () => {
      throw new Failure(503, "DOWN");
    }),
  ).rejects.toThrow("DOWN");
  await expect(guard.run(async () => false)).rejects.toThrow("CIRCUIT_OPEN");
  await Bun.sleep(35);
  const probe = guard.run(async () => true);
  await expect(guard.run(async () => false)).rejects.toThrow("CIRCUIT_OPEN");
  expect(await probe).toBe(true);
  expect(await guard.run(async () => 42)).toBe(42);
});

test("request budgets propagate and expired work never starts", async () => {
  const end = Date.now() + 1000;
  expect(await deadline.run(end, () => guarded("test", 3500, async (_, value) => Number(value)))).toBe(end);
  expect(() => deadline.run(Date.now() - 1, () => guarded("test", 3500, async () => 1))).toThrow("DEADLINE_EXCEEDED");
});
test("retry delay honours both Retry-After formats and caps jitter", () => {
  expect(retryAfter("3")).toBe(3000);
  expect(retryAfter("Thu, 01 Jan 1970 00:00:20 GMT", 0)).toBe(20000);
  expect(retryAfter("invalid")).toBe(0);
  const limited = new Failure(429, "RATE_LIMITED", undefined, 10000);
  expect(permanent(limited)).toBeFalse();
  expect(delayMs(0, limited)).toBe(10000);
  expect(delayMs(99, Error())).toBeLessThanOrEqual(60000);
  expect(permanent(new Failure(409, "CONFLICT"))).toBeTrue();
});
test("only deadlock and serialization failures replay a local transaction", async () => {
  let tries = 0;
  expect(
    await retryTransaction(async () => {
      tries++;
      if (tries < 3) throw { code: tries === 1 ? "40P01" : "40001" };
      return tries;
    }),
  ).toBe(3);
  await expect(
    retryTransaction(async () => {
      tries++;
      throw Error("business");
    }),
  ).rejects.toThrow("business");
  expect(tries).toBe(4);
});
test("durable jobs never copy bearer credentials", () => {
  const who = { merchant: "M", actor: "receiver", warehouse: "WH", token: "private" };
  expect(jobActor(who)).toEqual({ merchant: "M", actor: "receiver", warehouse: "WH" });
});
