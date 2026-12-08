import { forbidden, isAdmin } from "@/lib/admin";
import { simulatePlayers } from "@/lib/simulate";
import { getStore } from "@/lib/store";

// Replaces all simulated rows with a fresh seeded batch.
export async function POST(req: Request) {
  if (!isAdmin(req)) return forbidden();
  const body = (await req.json().catch(() => ({}))) as { n?: number; seed?: number };
  const n = Math.min(Math.max(Number(body.n) || 200, 10), 2000);
  const seed = Number(body.seed) || 42;
  const store = getStore();
  await store.clear("sim");
  const rows = simulatePlayers(n, seed);
  await store.upsertResponses(rows);
  return Response.json({ inserted: rows.length, seed });
}
