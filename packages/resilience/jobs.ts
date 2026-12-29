import { type Db, fingerprint, identifier, lock, once, type PgMutation, type Tx } from "@configuration/database";
import { conflict, Failure } from "@configuration/errors";
import { DATABASE } from "@configuration/tokens";
import type { JsonObject, JsonValue } from "@contracts/json";
import { Inject, Injectable } from "@nestjs/common";
import { log, stateSize } from "@observability";
import { delayMs, permanent, retryTransaction } from "@resilience/policy";
import { BackgroundWorker, task } from "@resilience/worker";

type Job = {
  merchant: string;
  kind: string;
  key: string;
  request: JsonObject;
  payload: JsonObject;
  lease: string;
  attempts: number;
};
type Finish<T> = (tx: Tx) => Promise<T>;
type Execute<P, T> = (payload: P) => Promise<Finish<T>>;

@Injectable()
export class OperationJobs extends BackgroundWorker {
  private readonly handlers = new Map<string, Execute<JsonObject, JsonValue>>();
  constructor(@Inject(DATABASE) private readonly db: Db) {
    super();
  }

  define<P extends JsonObject, T extends JsonValue>(kind: string, execute: Execute<P, T>, keepOnRejection = false) {
    if (this.handlers.has(kind)) throw Error("Duplicate operation " + kind);
    this.handlers.set(kind, (payload) => execute(payload as P));
    const completed = async (merchant: string, key: string, request: JsonObject, db: Db | Tx = this.db) => {
      const old = (
        await db.sql<{ fingerprint: string; response: T }[]>`select fingerprint,response from commands
        where merchant_id=${merchant} and kind=${kind} and key=${key}`
      )[0];
      if (old && old.fingerprint !== fingerprint(request)) throw conflict("IDEMPOTENCY_CONFLICT");
      return old;
    };
    const submit = async (
      merchant: string,
      key: string,
      resource: string,
      request: JsonObject,
      prepare: (tx: Tx) => Promise<P>,
    ): Promise<T> => {
      const result = await retryTransaction(() =>
        this.db.transaction(async (tx) => {
          await lock(tx, "command", [merchant, kind, key]);
          const old = await completed(merchant, key, request, tx);
          if (old) return old;
          await lock(tx, "resource", [merchant, resource]);
          const pending = await tx.sql<(Pick<Job, "kind" | "key" | "request"> & { next_attempt: Date | null })[]>`
            select kind,key,request,next_attempt from operation_jobs
          where merchant=${merchant} and ((kind=${kind} and key=${key}) or resource=${resource}) for update`;
          for (const row of pending) {
            if (row.kind === kind && row.key === key && fingerprint(row.request) !== fingerprint(request))
              throw conflict("IDEMPOTENCY_CONFLICT");
            if (!row.next_attempt) throw conflict("OPERATION_REVIEW_REQUIRED");
            throw new Failure(503, "OPERATION_PENDING", undefined, 1000);
          }
          const payload = await prepare(tx);
          const lease = identifier("lease");
          await tx.sql`insert into operation_jobs(merchant,kind,key,resource,request,payload,lease,next_attempt)
          values(${merchant},${kind},${key},${resource},${JSON.stringify(request)}::jsonb,${JSON.stringify(payload)}::jsonb,${lease},clock_timestamp() + interval '30 seconds')`;
          return { merchant, kind, key, request, payload, lease, attempts: 0 };
        }),
      );
      if ("response" in result) return result.response;
      return this.perform(result, execute, keepOnRejection);
    };

    return Object.assign(submit, { completed });
  }

  private async perform<P extends JsonObject, T extends JsonValue>(
    job: Job & { payload: P },
    execute: Execute<P, T>,
    keepOnRejection = true,
  ): Promise<T> {
    const { merchant, kind, key, request, lease, attempts } = job;

    let remoteDone = false;
    try {
      const finish = await execute(job.payload);
      remoteDone = true;
      return await retryTransaction(() =>
        this.db.transaction(async (tx) => {
          await lock(tx, "command", [merchant, kind, key]);
          const [, removed] =
            await tx.sql<PgMutation>`delete from operation_jobs where merchant=${merchant} and kind=${kind} and key=${key} and lease=${lease}`;
          if (removed !== 1) throw new Failure(503, "LEASE_EXPIRED");
          return once(tx, merchant, kind, key, request, () => finish(tx));
        }),
      );
    } catch (error) {
      const rejected = !remoteDone && permanent(error);
      if (
        rejected &&
        !keepOnRejection &&
        attempts === 0 &&
        error instanceof Failure &&
        [400, 404, 409, 422].includes(error.status) &&
        error.code !== "IDEMPOTENCY_CONFLICT"
      ) {
        await this.db
          .sql`delete from operation_jobs where merchant=${merchant} and kind=${kind} and key=${key} and lease=${lease}`;
      } else {
        const review = rejected || attempts >= 11;
        await this.db.sql`update operation_jobs set attempts=attempts+1,last_error=${String(error)},
          next_attempt=case when ${review} then null else clock_timestamp()+${delayMs(attempts, error)} * interval '1 ms' end
          where merchant=${merchant} and kind=${kind} and key=${key} and lease=${lease}`;
        log(review ? "error" : "warn", "operation interrupted", {
          kind,
          merchant,
          key,
          review,
          attempts: attempts + 1,
          error: String(error),
        });
      }
      throw error;
    }
  }

  async recover() {
    const [[job]] = await this.db.sql<PgMutation<Job>>`
      update operation_jobs set lease=${identifier("lease")},next_attempt=clock_timestamp() + interval '30 seconds'
      where (merchant,kind,key)=(select merchant,kind,key from operation_jobs where next_attempt<=now()
        order by next_attempt limit 1 for update skip locked) returning *
    `;
    if (!job) return;
    const handler = this.handlers.get(job.kind);
    if (!handler) throw Error("Unknown operation " + job.kind);
    await this.perform(job, handler);
  }

  protected tasks() {
    const work = task("operation recovery", 250, () => this.recover());
    const monitor = task("operation metrics", 5000, async () => {
      const [row] = await this.db.sql<{ pending: string; review: string }[]>`select count(next_attempt) as pending,
        count(*) filter(where next_attempt is null) as review from operation_jobs`;
      if (row)
        for (const [name, count] of Object.entries(row)) stateSize.set({ state: "operation_" + name }, Number(count));
    });
    return [work, monitor];
  }
}

export function jobActor({ merchant, actor, warehouse }: import("@contracts/documents").Actor) {
  return { merchant, actor, warehouse };
}
