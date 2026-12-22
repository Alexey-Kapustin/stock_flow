import type { Operation } from "@contracts/responses";

const rates = new Map([
  ["SHIP", 15000],
  ["RESTOCK", 3000],
  ["WRITE_OFF", 3000],
]);
export function charge(op: Operation) {
  const rate = rates.get(op.kind);
  if (!rate) return;
  return { ...op, tariff: "DEMO-RUB-v1", rate, amount: rate * op.quantity };
}
export type Charge = NonNullable<ReturnType<typeof charge>>;
export function reconcile(lines: Charge[], ledger: Operation[]) {
  const expected = ledger.map(charge).filter((l) => !!l);
  return (
    lines.length === expected.length &&
    expected.every((op) =>
      lines.some(
        (line) =>
          line.operationId === op.operationId &&
          line.kind === op.kind &&
          line.quantity === op.quantity &&
          line.amount === op.amount &&
          line.rate === op.rate &&
          line.tariff === op.tariff,
      ),
    )
  );
}

export type InvoiceLine = Charge & { source: string };
