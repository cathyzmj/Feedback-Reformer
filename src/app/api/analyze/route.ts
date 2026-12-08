import { connection } from "next/server";
import { forbidden, isAdmin } from "@/lib/admin";
import { runAnalysis } from "@/lib/analysis";
import { getStore } from "@/lib/store";
import type { SourceFilter } from "@/lib/types";

export const maxDuration = 60;

// GET: cached analysis (instant). POST: re-run it (OpenRouter, or offline fallback).
export async function GET() {
  await connection(); // always read fresh, never prerender
  return Response.json({ analysis: await getStore().getAnalysis() });
}

export async function POST(req: Request) {
  if (!isAdmin(req)) return forbidden();
  const s = new URL(req.url).searchParams.get("source");
  const source: SourceFilter = s === "sim" || s === "real" ? s : "all";
  const store = getStore();
  try {
    const { analysis, updated } = await runAnalysis(await store.listResponses(source));
    if (updated.length) await store.upsertResponses(updated);
    await store.saveAnalysis(analysis);
    return Response.json({ analysis, rescored: updated.length });
  } catch (e) {
    // Keep the last good analysis on screen if the model fails mid-demo
    return Response.json(
      { error: e instanceof Error ? e.message : String(e), analysis: await store.getAnalysis() },
      { status: 502 },
    );
  }
}
