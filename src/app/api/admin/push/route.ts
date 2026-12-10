import { route } from "@/server/route";
import { requireAdmin } from "@/server/auth";
import { pushInfo } from "@/server/admin/push";

export const GET = route(async (req) => pushInfo((await requireAdmin(req)).id));
