import { computeStats } from "@/lib/stats";
import { getStore } from "@/lib/store";
import type { SourceFilter } from "@/lib/types";

export async function GET(req: Request) {
  const s = new URL(req.url).searchParams.get("source");
  const source: SourceFilter = s === "sim" || s === "real" ? s : "all";
  const store = getStore();
  const rows = await store.listResponses("all");
  return Response.json(computeStats(rows, source, store.kind));
}
