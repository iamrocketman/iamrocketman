import { query, queryOne } from "@/server/db";
import { Errors } from "@/server/errors";
import { body, json, optStr, route, str } from "@/server/route";
import { hashPassword, requireAdmin, requireAdminRole } from "@/server/auth";
import { audit } from "@/server/security";
import * as v from "@/server/validate";

const USER_COLS = `id, email, name, role, is_active AS "isActive", last_login_at AS "lastLoginAt"`;

export const GET = route(async (req) => {
  const u = await requireAdmin(req);
  requireAdminRole(u);
  return query(`SELECT ${USER_COLS} FROM users ORDER BY created_at`);
});

export const POST = route(async (req) => {
  const u = await requireAdmin(req);
  requireAdminRole(u);
  const b = await body<Record<string, unknown>>(req);
  const emailIn = str(b, "email"), role = str(b, "role"), password = str(b, "password"), nameIn = optStr(b, "name");
  const e = new Errors();
  const email = v.email(e, "email", emailIn);
  const name = v.optText(e, "name", nameIn, 80);
  if (!["ADMIN", "STAFF"].includes(role)) e.add("role", "Invalid role");
  if ([...password].length < 12 || Buffer.byteLength(password) > 200) e.add("password", "At least 12 characters");
  e.finish();
  const hash = await hashPassword(password);
  const user = (await queryOne<{ id: string }>(
    `INSERT INTO users (email, name, role, password_hash) VALUES ($1,$2,$3,$4) RETURNING ${USER_COLS}`, [email, name, role, hash]))!;
  await audit(u.id, "user.created", "User", user.id, { role }, null);
  return json(user, { status: 201 });
});
