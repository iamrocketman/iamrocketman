import spec from "../../../../openapi.json";
import { route } from "@/server/route";
import { requireAdmin } from "@/server/auth";

export const GET = route(async (req) => {
  await requireAdmin(req);
  return spec;
});
