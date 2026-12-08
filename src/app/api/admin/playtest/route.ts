import { forbidden, isAdmin } from "@/lib/admin";
import { simulateRuns } from "@/lib/playtest/simulate";
import { getStore } from "@/lib/store";

// {"action":"simulate","n":200} replaces simulated runs;
// {"action":"reset","source":"sim"|"real"|"all"} deletes runs.
export async function POST(req: Request) {
  if (!isAdmin(req)) return forbidden();
  const body = (await req.json().catch(() => ({}))) as { action?: string; n?: number; seed?: number; source?: string };
  const store = getStore();
  if (body.action === "simulate") {
    const n = Math.min(Math.max(Number(body.n) || 200, 10), 1000);
    await store.clearRuns("sim");
    const runs = simulateRuns(n, Number(body.seed) || 42);
    await store.upsertRuns(runs);
    return Response.json({ inserted: runs.length });
  }
  if (body.action === "reset") {
    const source = body.source === "sim" || body.source === "real" ? body.source : "all";
    return Response.json({ deleted: await store.clearRuns(source) });
  }
  return Response.json({ error: "Unknown action" }, { status: 400 });
}
