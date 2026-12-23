import { AsyncLocalStorage } from "node:async_hooks";
import { Failure } from "@configuration/errors";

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
  private active = 0;
  private failures = 0;
  private openUntil = 0;
  private probing = false;
  constructor(
    private readonly limit = 64,
    private readonly threshold = 5,
    private readonly cooldown = 5000,
  ) {}

  async run<T>(work: () => Promise<T>): Promise<T> {
    if (this.openUntil > Date.now() || this.probing)
      throw new Failure(503, "CIRCUIT_OPEN", undefined, Math.max(0, this.openUntil - Date.now()));
    if (this.active >= this.limit) throw new Failure(503, "DEPENDENCY_BUSY");
    const probe = this.openUntil !== 0;
    this.probing = probe;
    this.active++;
    try {
      const result = await work();
      if (probe || !this.openUntil) this.openUntil = this.failures = 0;
      return result;
    } catch (error) {
      if (probe || !this.openUntil) {
        if (permanent(error) || (error instanceof Failure && error.code === "OPERATION_PENDING"))
          this.openUntil = this.failures = 0;
        else if (probe || ++this.failures >= this.threshold) this.openUntil = Date.now() + this.cooldown;
      }
      throw error;
    } finally {
      this.active--;
      if (probe) this.probing = false;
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
