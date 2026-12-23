import type { OnApplicationBootstrap, OnModuleDestroy } from "@nestjs/common";
import { log, workerRuns } from "@observability";

type Task = { name: string; intervalMs: number; run: () => Promise<void> };
type Stop = () => Promise<void>;

export function task(name: string, intervalMs: number, run: Task["run"]): Task {
  return { name, intervalMs, run };
}

export function startTask({ name, intervalMs, run }: Task): Stop {
  let stopped = false;
  let running: Promise<void> | undefined;
  let failures = 0;
  async function execute() {
    try {
      await run();
      failures = 0;
      workerRuns.inc({ task: name, outcome: "success" });
    } catch (error) {
      failures++;
      workerRuns.inc({ task: name, outcome: "failure" });
      log("error", name + " failed", { failures, error: String(error) });
    }
  }
  function tick() {
    if (stopped) return;
    running = execute().finally(() => {
      if (stopped) return;
      const backoff = Math.min(5000, intervalMs * 2 ** Math.min(failures, 7));
      timer = setTimeout(tick, Math.max(intervalMs, backoff));
    });
  }
  let timer = setTimeout(tick, 0);
  return async () => {
    stopped = true;
    clearTimeout(timer);
    await running;
  };
}

export abstract class BackgroundWorker implements OnApplicationBootstrap, OnModuleDestroy {
  private stops?: Stop[];
  protected abstract tasks(): Task[];

  onApplicationBootstrap() {
    this.stops ??= this.tasks().map(startTask);
  }

  async onModuleDestroy() {
    await Promise.all(this.stops?.map((stop) => stop()) ?? []);
  }
}
