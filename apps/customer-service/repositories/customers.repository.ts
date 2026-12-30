import { type Db, fingerprint } from "@configuration/database";
import { listPage } from "@configuration/lists";
import { DATABASE } from "@configuration/tokens";
import type { Input } from "@configuration/validation";
import { customerId, type Profile, type ProfileUpdate } from "@contracts/customers";
import type { address } from "@contracts/delivery";
import type { customerQuery } from "@contracts/pagination";
import { Inject, Injectable } from "@nestjs/common";
import type { z } from "zod";

type ProfileRow = Omit<Profile, "lastOrderAt" | "email"> & { lastOrderAt: Date; email: string | null };
function view({ email, lastOrderAt, ...row }: ProfileRow): Profile {
  return { ...row, ...(email !== null && { email }), lastOrderAt: lastOrderAt.toISOString() };
}

@Injectable()
export class CustomersRepository {
  constructor(@Inject(DATABASE) private readonly db: Db) {}
  async project(merchant: string, { customer, revision, orderedAt, address }: ProfileUpdate) {
    const { externalId, fullName, phone, email } = customer;
    const id = customerId(merchant, externalId);
    await this.db.transaction(async (tx) => {
      await tx.sql`insert into customers (merchant,id,external_id,full_name,phone,email,revision,last_order_at)
        values (${merchant},${id},${externalId},${fullName},${phone},${email ?? null},${revision},${orderedAt})
        on conflict (merchant,external_id) do update set full_name=excluded.full_name,phone=excluded.phone,
          email=excluded.email,revision=excluded.revision,last_order_at=excluded.last_order_at
        where customers.revision<excluded.revision`;
      if (address) {
        const normalized = Object.fromEntries(
          Object.entries(address).map(([field, value]) => [field, value?.toLowerCase().replace(/\s+/g, " ")]),
        );
        await tx.sql`insert into customer_addresses (merchant,customer_id,fingerprint,address,revision)
          values (${merchant},${id},${fingerprint(normalized)},${JSON.stringify(address)}::jsonb,${revision})
          on conflict (merchant,customer_id,fingerprint) do update set address=excluded.address,revision=excluded.revision
          where customer_addresses.revision<excluded.revision`;
      }
    });
    return { customerId: id };
  }
  async list(merchant: string, { limit, cursor, externalId }: Input<typeof customerQuery>) {
    const rows = await this.db.sql<
      ProfileRow[]
    >`select id as "customerId", external_id as "externalId", full_name as "fullName",
      phone,email,last_order_at as "lastOrderAt" from customers
      where merchant=${merchant} and id>${cursor ?? ""} and (${externalId ?? null}::text is null or external_id=${externalId ?? null}) order by id limit ${limit + 1}`;
    return listPage("customers", rows.map(view), limit, (row) => row.customerId);
  }
  async detail(merchant: string, id: string) {
    const [row] = await this.db.sql<(ProfileRow & { addresses: z.infer<typeof address>[] })[]>`
      select id as "customerId", external_id as "externalId", full_name as "fullName",phone,email,last_order_at as "lastOrderAt",
        coalesce((select jsonb_agg(a.address order by a.revision desc) from customer_addresses a
          where a.merchant=c.merchant and a.customer_id=c.id),'[]'::jsonb) as addresses
      from customers c where merchant=${merchant} and id=${id}`;
    if (!row) return;
    const { addresses, ...profile } = row;
    return { ...view(profile), addresses };
  }
}
