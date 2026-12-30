import type { receipt } from "@contracts";
import type { z } from "zod";

export type Receipt = z.infer<typeof receipt>;
export type ReceiptRecord = {
  id: string;
  fingerprint: string;
  warehouse: string;
  status: "PENDING" | "RECEIVED" | "PLACED" | "PARTIALLY_PLACED";
};
export function receiptSummary({
  id,
  status,
  payload,
}: {
  id: string;
  status: ReceiptRecord["status"];
  payload: Receipt;
}) {
  const { warehouseId, supplierDocument, items } = payload;
  return {
    receiptId: id,
    warehouseId,
    supplierDocument,
    status,
    expectedQuantity: items.reduce((sum, line) => sum + (line.expectedQuantity ?? line.quantity), 0),
    quantity: items.reduce((sum, line) => sum + line.quantity, 0),
    damaged: items.reduce((sum, line) => sum + line.damaged, 0),
  };
}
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
