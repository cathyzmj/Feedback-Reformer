import { getStore } from "@/lib/store";
import { MODULE_IDS, rotatedOrder } from "@/lib/survey";
import type { AssignRequest, AssignResponse, ResponseRecord, Variant } from "@/lib/types";

// Alternating A/B assignment (not random), plus Latin-square module order for B.
// Creates the response row at start, so completion rates have a denominator.
export async function POST(req: Request) {
  const body = (await req.json().catch(() => ({}))) as AssignRequest;
  const store = getStore();
  const n = await store.nextCounter();
  const forced = body.forceVariant === "A" || body.forceVariant === "B" ? body.forceVariant : undefined;
  const variant: Variant = forced ?? (n % 2 === 1 ? "A" : "B");
  const moduleOrder = variant === "B" ? rotatedOrder(n) : MODULE_IDS;
  const now = new Date().toISOString();

  const record: ResponseRecord = {
    id: crypto.randomUUID(),
    createdAt: now,
    updatedAt: now,
    source: "real",
    variant,
    moduleOrder,
    modules: {},
    modulesCompleted: 0,
    effortScore: null,
    band: null,
    flags: [],
    aiFlags: [],
    simIsCareless: null,
    persona: null,
  };
  await store.upsertResponses([record]);

  const res: AssignResponse = { responseId: record.id, variant, moduleOrder };
  return Response.json(res);
}
