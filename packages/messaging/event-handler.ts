import type { Tx } from "@configuration/database";
import type { Event } from "@contracts";

export abstract class EventHandler {
  abstract handle(tx: Tx, event: Event): Promise<void>;
}
