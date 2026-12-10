import { route } from "@/server/route";
import { requireAdmin } from "@/server/auth";

export const GET = route(async (req) => {
  const u = await requireAdmin(req);
  return { id: u.id, email: u.email, name: u.name, role: u.role };
});
