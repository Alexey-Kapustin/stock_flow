import assert from "node:assert/strict";
import type { Db } from "@configuration/database";
import { LedgerRepository } from "@inventory/repositories/ledger.repository";
import { move } from "@inventory/repositories/stock-movements";
import { point } from "@inventory/services/types";

export async function verifyStockAudit(db: Db) {
  const ledger = new LedgerRepository(db);
  const scope = { merchant: "audit", warehouse: "W" };
  const ctx = { ...scope, actor: "test", operation: "op" };
  const item = { sku: "S", lot: "L", quantity: 7 };
  const cell = point("cell", "AVAILABLE");
  const pending = async () => (await db.sql`select id from stock_checks where pending_since is not null`).length;
  const checkReplay = async () => {
    const { differences } = await ledger.reconcile(scope.merchant, scope.warehouse);
    const rows = await db.sql`select sku,lot,location,state,expected,actual from stock_mismatches
      where merchant='audit' and warehouse='W' order by sku,lot,location,state`;
    assert.deepEqual(rows, differences);
  };
  await db.sql`insert into lots(merchant,warehouse,sku,lot) values('audit','W','S','L')`;
  await db.transaction(async (tx) => {
    await move(tx, ctx, "RECEIVE", item, point("outside"), point("dock", "RECEIVING"));
    await move(tx, ctx, "PUTAWAY", item, point("dock", "RECEIVING"), cell);
  });
  assert.equal(await pending(), 2);
  assert.equal(await ledger.audit(), 0);
  assert.equal(await pending(), 0);
  await checkReplay();
  await assert.rejects(
    db.transaction(async (tx) => {
      await move(tx, ctx, "RESERVE", item, cell, point("cell", "RESERVED"));
      throw Error("rollback");
    }),
    /rollback/,
  );
  assert.equal(await pending(), 0);

  await db.sql`update stock_balances set location='another' where merchant='audit' and location='cell'`;
  assert.equal(await pending(), 2);
  await Promise.all([ledger.audit(), ledger.audit()]);
  assert.equal(await ledger.audit(), 2);
  assert.equal(await pending(), 0);
  await checkReplay();
  await db.sql`delete from stock_balances where merchant='audit' and location='another'`;
  assert.equal(await ledger.audit(), 1);
  await checkReplay();
  await db.sql`insert into stock_balances(merchant,warehouse,sku,lot,location,state,quantity)
    values('audit','W','S','L','cell','AVAILABLE',7)`;
  assert.equal(await ledger.audit(), 0);

  await db.sql`insert into stock_movements(operation_id,kind,merchant,warehouse,sku,lot,quantity,source,destination,destination_state,actor)
    values('test','RECEIVE','audit','W','S','L',2,'outside','cell','AVAILABLE','test')`;
  assert.equal(await pending(), 1);
  assert.equal(await ledger.audit(), 1);
  await checkReplay();
  await db.sql`update stock_balances set quantity=9 where merchant='audit' and location='cell'`;
  assert.equal(await new LedgerRepository(db).audit(), 0);
  await checkReplay();

  await db.sql`insert into stock_balances(merchant,warehouse,sku,lot,location,state,quantity)
    select 'audit','W','S','L','b'||i,'AVAILABLE',0 from generate_series(1,501) i`;
  assert.equal(await pending(), 501);
  assert.equal(await ledger.audit(), 0);
  assert.equal(await pending(), 1);
  assert.equal(await ledger.audit(), 0);
  assert.equal(await pending(), 0);
  await checkReplay();
  console.log(
    "Incremental audit matched journal replay after rollback, concurrent checks, key changes and batched corrections",
  );
}
