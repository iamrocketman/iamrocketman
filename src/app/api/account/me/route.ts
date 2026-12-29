import { tx } from "@/server/db";
import { Errors } from "@/server/errors";
import { body, optStr, route, str } from "@/server/route";
import { enforce } from "@/server/security";
import { phone as vPhone, text } from "@/server/validate";
import { phoneKey, phoneTakenLocked, requireGuest } from "@/server/guest";
import { phoneInUse, publicGuest } from "@/server/account";

export const GET = route(async (req) => publicGuest(await requireGuest(req)));

export const PATCH = route(async (req) => {
  const g = await requireGuest(req);
  const b = await body(req);
  const [rawName, rawPhone] = [str(b, "name"), optStr(b, "phone")];
  const e = new Errors();
  const name = text(e, "name", rawName, 2, 120);
  const phone = vPhone(e, "phone", rawPhone);
  e.finish();
  const changed = phoneKey(phone) !== phoneKey(g.phone);
  if (changed) await enforce(`guest:phone:${g.id}`, 5, 3600, "You've changed your phone number several times. Please try again later.");
  await tx(async (c) => {
    if (changed && (await phoneTakenLocked(phone, g.id, c))) throw phoneInUse();
    await c.query("UPDATE guests SET name = $2, phone = $3, updated_at = now() WHERE id = $1", [g.id, name, phone]);
  });
  return publicGuest({ ...g, name, phone });
});
