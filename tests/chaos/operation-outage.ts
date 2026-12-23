import assert from "node:assert/strict";
import { warehouseId } from "@contracts";
import { fingerprint } from "@contracts/fingerprint";
import type { Balance } from "@simulator";
import { ApiError, client, until } from "@testing/client";

const [mode, run] = Bun.argv.slice(2);
if (!run || !["setup", "interrupt", "verify"].includes(mode ?? ""))
  throw Error("Use setup|interrupt|verify and a fresh run ID");
const api = client("M-02");
const item = { sku: "USB-01", lot: run, quantity: 1 };
const line = { ...item, location: "B-01-01-01" };
const body = { ...line, from: warehouseId, to: "WH-TUL-01" };
const transferId = "TR-" + fingerprint(["M-02", run]);
const send = () => api.post<{ transferId: string }>("gateway", "/v1/transfers", "supervisor", run, body);
if (mode === "setup") {
  const receipt = await api.post<{ receiptId: string }>("gateway", "/v1/receipts", "receiver", run, {
    warehouseId,
    supplierDocument: run,
    items: [item],
  });
  await api.post("gateway", "/v1/receipts/" + receipt.receiptId + "/putaway", "receiver", run, { items: [line] });
} else if (mode === "interrupt") {
  await assert.rejects(
    send(),
    (error: unknown) =>
      error instanceof ApiError &&
      ((error.status === 503 && error.code === "DEPENDENCY_UNAVAILABLE") ||
        (error.status === 504 && error.code === "DEPENDENCY_TIMEOUT")),
  );
} else {
  const balance = async () =>
    (await api.get<Balance[]>("gateway", "/v1/inventory?sku=" + item.sku)).filter((row) => row.lot === run);

  await until(
    async () =>
      (await balance()).some(
        (row) => row.location === transferId && row.state === "IN_TRANSIT" && row.quantity === 1,
      ) || undefined,
    "autonomous stock transfer",
    60000,
  );
  const target = client("M-02", body.to);
  const result = await until(async () => {
    try {
      return await target.post<{ received: number }>(
        "gateway",
        "/v1/transfers/" + transferId + "/receive",
        "receiver",
        run,
        { quantity: 1 },
      );
    } catch (error) {
      if (!(error instanceof ApiError && [404, 503].includes(error.status))) throw error;
    }
  }, "recovered document");
  assert.equal(result.received, 1);
  assert.equal((await send()).transferId, transferId);
  const final = await balance();
  assert.equal(final.length, 1);
  assert.equal(final[0]?.quantity, 1);
  assert.equal(final[0]?.state, "RECEIVING");
  const journal = await api.get<{ receiptId?: string; kind: string }[]>(
    "gateway",
    "/v1/movements?warehouseId=" + warehouseId,
  );
  assert.equal(journal.filter((row) => row.receiptId === transferId && row.kind === "TRANSFER_SEND").length, 1);
  console.log("Warehouse recovered the transfer across a restart, one movement after client replay");
}
