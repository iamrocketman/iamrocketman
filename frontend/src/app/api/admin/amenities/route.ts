import { query, queryOne } from "@/server/db";
import { Errors } from "@/server/errors";
import { body, json, optStr, route, str } from "@/server/route";
import { requireAdmin, requireAdminRole } from "@/server/auth";
import * as v from "@/server/validate";

export const GET = route(async (req) => {
  await requireAdmin(req);
  return query("SELECT id, key, name, icon, category FROM amenities ORDER BY sort_order, name");
});

export const POST = route(async (req) => {
  const u = await requireAdmin(req);
  requireAdminRole(u);
  const b = await body(req);
  const nameIn = str(b, "name"), iconIn = optStr(b, "icon"), catIn = optStr(b, "category");
  const e = new Errors();
  const name = v.text(e, "name", nameIn, 2, 60);
  e.finish();
  const key = name.toLowerCase().replace(/[^a-z0-9]/g, "-").split("-").filter(Boolean).join("-");
  const ic = iconIn === null ? "" : v.clean(iconIn);
  const icon = ic && ic.length <= 40 && /^[A-Za-z0-9]+$/.test(ic) ? ic : "Check";
  const cat = catIn === null ? "" : v.clean(catIn);
  const category = [...(cat || "General")].slice(0, 40).join("");
  const a = await queryOne(
    `INSERT INTO amenities (key, name, icon, category, sort_order) VALUES ($1,$2,$3,$4,(SELECT COALESCE(max(sort_order)+1,0) FROM amenities))
     RETURNING id, key, name, icon, category`, [key, name, icon, category]);
  return json(a, { status: 201 });
});
