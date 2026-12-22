import type { ReturnRequest, Shipment } from "../../../packages/contracts/network";

export function returnedLines(shipment: Shipment, request: ReturnRequest, previous: number) {
  let remaining = request.quantity;
  const items = [];
  for (const line of shipment.lines.filter((l) => l.sku === request.sku)) {
    const skip = Math.min(line.quantity, previous);
    previous -= skip;
    const quantity = Math.min(remaining, line.quantity - skip);
    if (quantity) items.push({ ...line, quantity });
    remaining -= quantity;
  }
  return remaining === 0 ? items : null;
}
