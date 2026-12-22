import type { z } from "zod";
import type { receipt } from "../../../packages/contracts";

export type Receipt = z.infer<typeof receipt>;
export type ReceiptRecord = { id: string; fingerprint: string; warehouse: string; status: string };
export function discrepancies(receipt: Receipt) {
  return receipt.items.flatMap((line) => {
    const expected = line.expectedQuantity ?? line.quantity;
    return expected === line.quantity && !line.damaged
      ? []
      : [
          {
            sku: line.sku,
            lot: line.lot,
            expected,
            received: line.quantity,
            damaged: line.damaged,
          },
        ];
  });
}
