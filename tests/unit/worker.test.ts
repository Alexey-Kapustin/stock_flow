import { expect, test } from "bun:test";
import { BackgroundWorker, startTask, task } from "@resilience/worker";

test("worker starts once, does not overlap ticks and drains running work on shutdown", async () => {
  let calls = 0;
  let closed = false;
  const started = Promise.withResolvers<void>();
  const finish = Promise.withResolvers<void>();
  class Worker extends BackgroundWorker {
    protected tasks() {
      return [
        task("held", 1, async () => {
          calls++;
          started.resolve();
          await finish.promise;
        }),
      ];
    }
  }
  const worker = new Worker();
  worker.onApplicationBootstrap();
  worker.onApplicationBootstrap();
  await started.promise;
  await Bun.sleep(10);
  expect(calls).toBe(1);
  const done = worker.onModuleDestroy().then(() => {
    closed = true;
  });
  await Bun.sleep(5);
  expect(closed).toBeFalse();
  finish.resolve();
  await done;
  await Bun.sleep(5);
  expect(calls).toBe(1);
});

test("a synchronous failure and a rejected promise do not stop the next tick", async () => {
  const passed = Promise.withResolvers<void>();
  let attempts = 0;
  const stop = startTask(
    task("recovery test", 1, () => {
      attempts++;
      if (attempts === 1) throw Error("sync failure");
      if (attempts === 2) return Promise.reject(Error("async failure"));
      passed.resolve();
      return Promise.resolve();
    }),
  );
  try {
    await passed.promise;
  } finally {
    await stop();
  }
  expect(attempts).toBe(3);
});
