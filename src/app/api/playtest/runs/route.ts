import { simulateRuns } from "@/lib/playtest/simulate";
import { getStore } from "@/lib/store";

const SIM_PLAYERS = 200; // 100 per build

// GET /api/playtest/runs            -> every run summary (no samples), seeding the 200 simulated players if there are none
// GET /api/playtest/runs?ids=a,b,c  -> those runs with samples, for the 5 x 4 monitor grid and the fix clips
export async function GET(req: Request) {
  const store = getStore();
  const ids = new URL(req.url).searchParams.get("ids");
  if (ids) {
    const list = ids.split(",").filter((id) => /^(run|sim)-[a-z0-9-]+$/.test(id)).slice(0, 40);
    return Response.json(await store.getRuns(list));
  }
  let runs = await store.listRuns();
  if (!runs.some((r) => r.source === "sim")) {
    await store.upsertRuns(simulateRuns(SIM_PLAYERS, 42));
    runs = await store.listRuns();
  }
  return Response.json(runs);
}
