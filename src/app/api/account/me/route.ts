import { query } from "@/server/db";
import { Errors } from "@/server/errors";
import { body, optStr, route, str } from "@/server/route";
import { text } from "@/server/validate";
import { requireGuest } from "@/server/guest";
import { optPhone, publicGuest } from "@/server/account";

export const GET = route(async (req) => publicGuest(await requireGuest(req)));

export const PATCH = route(async (req) => {
  const g = await requireGuest(req);
  const b = await body(req);
  const [rawName, rawPhone] = [str(b, "name"), optStr(b, "phone")];
  const e = new Errors();
  const name = text(e, "name", rawName, 2, 120);
  const phone = optPhone(e, "phone", rawPhone);
  e.finish();
  await query("UPDATE guests SET name = $2, phone = $3, updated_at = now() WHERE id = $1", [g.id, name, phone]);
  return publicGuest({ ...g, name, phone });
});
