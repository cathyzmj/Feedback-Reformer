import { forbidden, isAdmin } from "@/lib/admin";
import { getStore } from "@/lib/store";

// Deletes rows for one source ("sim" | "real") or everything ("all").
export async function POST(req: Request) {
  if (!isAdmin(req)) return forbidden();
  const body = (await req.json().catch(() => ({}))) as { source?: string };
  const source = body.source === "sim" || body.source === "real" || body.source === "all" ? body.source : null;
  if (!source) return Response.json({ error: "source must be sim, real or all" }, { status: 400 });
  const deleted = await getStore().clear(source);
  return Response.json({ deleted });
}
