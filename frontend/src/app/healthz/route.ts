import { queryOne } from "@/server/db";

export const dynamic = "force-dynamic";

export async function GET() {
  const ok = await queryOne("SELECT 1").then(() => true, () => false);
  return Response.json({ status: ok ? "ok" : "degraded", database: ok }, { status: ok ? 200 : 503 });
}
