// Who appears where on the monitor. Client-safe and deterministic, so the home
// page and the monitor pick the same simulated player.

import { FRICTION } from "./detect";
import type { RunSummary, Variant } from "./types";

export const HOME_PLAY_MS = 15000; // the home screen stops both games after 15 s
export const LAST_REAL_RUN_KEY = "breadcrumb.lastRealRun";

const frictionBefore = (r: RunSummary, ms: number) =>
  r.analysis?.badges.filter((b) => FRICTION.includes(b.type) && b.t0 < ms).length ?? 0;

/** The simulated player shown next to the real one on the home screen: the most friction in its first 15 s. */
export function pickFeatured(runs: RunSummary[], variant: Variant = "A", withinMs = HOME_PLAY_MS): RunSummary | null {
  const pool = runs.filter((r) => r.source === "sim" && r.variant === variant && r.analysis);
  if (!pool.length) return null;
  return [...pool].sort((a, b) => frictionBefore(b, withinMs) - frictionBefore(a, withinMs) || a.id.localeCompare(b.id, "en", { numeric: true }))[0];
}

/** Simulated players of one build in a stable order, the featured one first. */
export function simOrder(runs: RunSummary[], variant: Variant, featuredId: string | null): RunSummary[] {
  const pool = runs
    .filter((r) => r.source === "sim" && r.variant === variant)
    .sort((a, b) => a.id.localeCompare(b.id, "en", { numeric: true }));
  const i = pool.findIndex((r) => r.id === featuredId);
  if (i > 0) pool.unshift(...pool.splice(i, 1));
  return pool;
}
