import { after } from "next/server";
import { aiFixes } from "@/lib/playtest/aiFixes";
import { computeInsights } from "@/lib/playtest/insights";
import type { RunSource } from "@/lib/playtest/types";
import { getStore } from "@/lib/store";

export async function GET(req: Request) {
  const s = new URL(req.url).searchParams.get("source");
  const source: RunSource | "all" = s === "sim" || s === "real" ? s : "all";
  const store = getStore();
  const stats = computeInsights(await store.listRuns(), source, store.kind);
  // AI rewrites the rule-based top 3 in the background; until it's ready the rules version is served.
  const { fixes, by, pending } = await aiFixes(stats, store);
  // On Vercel the function would freeze once the response is sent; after() keeps it alive for the AI call.
  if (pending) after(() => pending);
  // Everything the shown top 3 doesn't already cover goes in the list below it
  const moreRecommendations = [...stats.recommendations, ...(stats.moreRecommendations ?? [])].filter(
    (r) => !fixes.some((f) => f.title === r.title || (r.badge && f.badge === r.badge)),
  );
  return Response.json({ ...stats, recommendations: fixes, moreRecommendations, fixesBy: by });
}
