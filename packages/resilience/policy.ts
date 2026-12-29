import { AsyncLocalStorage } from "node:async_hooks";
import { Failure } from "@configuration/errors";
import {
  BulkheadFullError,
  BulkheadPolicy,
  CircuitBreakerPolicy,
  CircuitOpenError,
  ResiliencePolicy,
} from "@nestjs/resilience";

export const deadline = new AsyncLocalStorage<number>();

export function retryAfter(value?: string | null, now = Date.now()) {
  if (!value) return 0;
  const ms = /^\d+$/.test(value) ? Number(value) * 1000 : Date.parse(value) - now;
  return Number.isFinite(ms) ? Math.min(86400000, Math.max(0, ms)) : 0;
}

export function delayMs(attempt: number, error: unknown) {
  const cap = Math.min(60000, 1000 * 2 ** Math.min(6, attempt));
  return Math.max(Math.round(cap * (0.5 + Math.random() / 2)), error instanceof Failure ? error.retryAfterMs : 0);
}

export function permanent(error: unknown) {
  return error instanceof Failure && error.status < 500 && ![408, 425, 429].includes(error.status);
}

export async function retryTransaction<T>(work: () => Promise<T>): Promise<T> {
  for (let i = 0; ; i++) {
    try {
      return await work();
    } catch (error) {
      const code = (error as { code?: string })?.code;
      if (i >= 2 || (code !== "40P01" && code !== "40001")) throw error;
      await Bun.sleep(Math.random() * 50 * (i + 1));
    }
  }
}

export class DependencyGuard {
  private readonly policy: ResiliencePolicy;
  constructor(limit = 64, threshold = 5, cooldown = 5000) {
    this.policy = ResiliencePolicy.wrap(
      new CircuitBreakerPolicy({
        failureRateThreshold: 100,
        minimumCalls: threshold,
        slidingWindow: { type: "count", size: threshold },
        openDuration: cooldown,
        halfOpenMaxCalls: 1,
        recordIf: () => true,
      }),
      new BulkheadPolicy({ maxConcurrent: limit, maxQueue: 0 }),
    );
  }
  async run<T>(work: () => Promise<T>): Promise<T> {
    try {
      const result = await this.policy.execute(async () => {
        try {
          return { value: await work() };
        } catch (error) {
          // A business rejection is still a successful connection to the dependency.
          if (permanent(error) || (error instanceof Failure && error.code === "OPERATION_PENDING")) return { error };
          throw error;
        }
      });
      if ("error" in result) throw result.error;
      return result.value;
    } catch (error) {
      if (error instanceof CircuitOpenError) throw new Failure(503, "CIRCUIT_OPEN", undefined, error.retryAfterMs);
      if (error instanceof BulkheadFullError) throw new Failure(503, "DEPENDENCY_BUSY");
      throw error;
    }
  }
}

const dependencies = new Map<string, DependencyGuard>();
export function guarded<T>(target: string, timeout: number, work: (signal: AbortSignal, end: string) => Promise<T>) {
  const end = Math.min(deadline.getStore() ?? Infinity, Date.now() + timeout);
  const remaining = end - Date.now();
  if (remaining <= 0) throw new Failure(504, "DEADLINE_EXCEEDED");
  const guard = dependencies.get(target) ?? new DependencyGuard();
  dependencies.set(target, guard);
  return guard.run(async () => {
    const signal = AbortSignal.timeout(remaining);
    try {
      return await work(signal, String(end));
    } catch (error) {
      if (error instanceof Failure) throw error;
      if (signal.aborted) throw new Failure(504, "DEPENDENCY_TIMEOUT");
      throw new Failure(503, "DEPENDENCY_UNAVAILABLE");
    }
  });
}
