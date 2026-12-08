import { computeInsights } from "@/lib/playtest/insights";
import type { RunSource } from "@/lib/playtest/types";
import { getStore } from "@/lib/store";

export async function GET(req: Request) {
  const s = new URL(req.url).searchParams.get("source");
  const source: RunSource | "all" = s === "sim" || s === "real" ? s : "all";
  const store = getStore();
  return Response.json(computeInsights(await store.listRuns(), source, store.kind));
}
