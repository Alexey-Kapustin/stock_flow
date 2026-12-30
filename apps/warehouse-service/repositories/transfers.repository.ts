import type { Db } from "@configuration/database";
import { DATABASE } from "@configuration/tokens";
import type { Input } from "@configuration/validation";
import { type transferQuery, transferRow } from "@contracts/document-lists";
import { Inject, Injectable } from "@nestjs/common";

@Injectable()
export class TransfersRepository {
  constructor(@Inject(DATABASE) private readonly db: Db) {}
  async list(
    merchant: string,
    warehouse: string,
    { limit, cursor, direction, status, ...filters }: Input<typeof transferQuery>,
  ) {
    const rows = await this.db.sql<{ body: object; direction: string; status: string; receiptIds: string[] }[]>`
      with scoped as (
        select id,body,case when body->>'from'=${warehouse} then 'OUTBOUND' else 'INBOUND' end as direction,
          case when (body->>'inTransit')::int=0 then 'RECEIVED'
            when (body->>'received')::int>0 then 'PARTIALLY_RECEIVED' else 'IN_TRANSIT' end as status
        from documents where merchant=${merchant} and id>${cursor ?? ""}
          and (body->>'from'=${warehouse} or body->>'to'=${warehouse})
          and body @> ${JSON.stringify(filters)}::jsonb
      )
      select body,direction,status,array(
        select response->>'receiptId' from commands where merchant_id=${merchant} and kind='arrival'
        and response->>'transferId'=scoped.id order by (response->>'received')::int
      ) as "receiptIds"
      from scoped where (${direction ?? null}::text is null or direction=${direction ?? null})
        and (${status ?? null}::text is null or status=${status ?? null})
      order by id limit ${limit + 1}`;
    return rows.map(({ body, ...fields }) => transferRow.parse({ ...body, ...fields }));
  }
}
