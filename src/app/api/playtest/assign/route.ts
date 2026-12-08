import { getStore } from "@/lib/store";
import type { AssignRunResponse, Variant } from "@/lib/playtest/types";

// Alternates A/B (or forces it with {"v":"A"|"B"}) and returns a fresh run id.
export async function POST(req: Request) {
  const body = (await req.json().catch(() => ({}))) as { v?: string };
  const n = await getStore().nextCounter();
  const variant: Variant = body.v === "A" || body.v === "B" ? body.v : n % 2 === 1 ? "A" : "B";
  const res: AssignRunResponse = { runId: `run-${Date.now().toString(36)}-${n}`, variant };
  return Response.json(res);
}
