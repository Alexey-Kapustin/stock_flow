import { address, customer } from "@contracts/delivery";
import { fingerprint } from "@contracts/fingerprint";
import { id, timestamp } from "@contracts/primitives";
import { z } from "zod";

const registered = customer.required({ externalId: true });
export const profileUpdate = z.strictObject({
  customer: registered,
  revision: z.int().positive(),
  orderedAt: timestamp,
  address: address.optional(),
});
export const profile = registered.extend({ customerId: id, lastOrderAt: timestamp });
export const profileDetail = profile.extend({ addresses: address.array() });
export const customerList = z.object({ customers: profile.array(), nextCursor: id.nullable() });
export type ProfileUpdate = z.infer<typeof profileUpdate>;
export type Profile = z.infer<typeof profile>;

export const customerId = (merchant: string, externalId: string) => "CUS-" + fingerprint([merchant, externalId]);
