import type { receipt } from "@contracts";
import type { z } from "zod";

export type Receipt = z.infer<typeof receipt>;
export type ReceiptRecord = {
  id: string;
  fingerprint: string;
  warehouse: string;
  status: "PENDING" | "RECEIVED" | "PLACED" | "PARTIALLY_PLACED";
};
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
