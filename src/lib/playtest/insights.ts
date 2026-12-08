// Runs in, studio-facing answers out: A vs B metrics, said vs did,
// recommendations and a verdict. Pure function, no I/O.

import { FRICTION } from "./detect";
import { reachedSections, SECTIONS, signed, statedEase, statedEnjoyment } from "./questions";
import { simUnreliable } from "./simulate";
import type {
  BadgeType,
  NodeId,
  PlaytestStats,
  RatingInsight,
  Recommendation,
  RunSource,
  RunSummary,
  Variant,
  VariantInsight,
} from "./types";

const NODES: NodeId[] = ["discovery", "affordance", "mechanics", "progression"];
const BADGES: BadgeType[] = [...FRICTION, "FAST_PROGRESSION"];

const mean = (xs: number[]) => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : null);
// Times use the median: one tab left open for half an hour mustn't flip the verdict
const median = (xs: number[]) => {
  if (!xs.length) return null;
  const s = [...xs].sort((a, b) => a - b);
  const mid = s.length >> 1;
  return s.length % 2 ? s[mid] : (s[mid - 1] + s[mid]) / 2;
};
const pct = (x: number) => `${Math.round(x * 100)}%`;
const secs = (ms: number | null) => (ms === null ? "n/a" : `${(ms / 1000).toFixed(1)}s`);

function variantInsight(variant: Variant, runs: RunSummary[]): VariantInsight {
  const rs = runs.filter((r) => r.variant === variant && r.analysis);
  const done = rs.filter((r) => r.analysis!.completed);
  // Runs cut off by the 15 s demo clock don't count for or against completion
  const judged = rs.filter((r) => r.analysis!.completed || !r.events.some((e) => e.type === "timeout"));
  const avgNodeMs = Object.fromEntries(
    NODES.map((n) => [n, median(rs.map((r) => r.analysis!.nodeMs[n]).filter((v): v is number => v !== null))]),
  ) as Record<NodeId, number | null>;
  const badgeRate = Object.fromEntries(
    BADGES.map((b) => [b, rs.length ? rs.filter((r) => r.analysis!.badges.some((x) => x.type === b)).length / rs.length : 0]),
  ) as Record<BadgeType, number>;
  return {
    variant,
    runs: rs.length,
    completionRate: judged.length ? done.length / judged.length : 0,
    avgDurationMs: median(done.map((r) => r.analysis!.durationMs)),
    avgNodeMs,
    badgeRate,
    avgRedundancy: mean(rs.map((r) => r.analysis!.pathRedundancy)) ?? 0,
    avgFalls: mean(rs.map((r) => r.analysis!.falls)) ?? 0,
  };
}

/** What players said about difficulty and enjoyment. A part only counts for players who got there. */
function ratingInsight(variant: Variant, clean: RunSummary[]): RatingInsight {
  const rs = clean.filter((r) => r.variant === variant);
  const perPart = (field: "sections" | "difficulty") =>
    Object.fromEntries(
      SECTIONS.map((s) => [
        s.id,
        mean(rs.filter((r) => reachedSections(r.events).includes(s.id)).map((r) => r.answers![field]?.[s.id]).filter((v): v is number => v !== undefined)),
      ]),
    ) as RatingInsight["sections"];
  const enjoy = mean(rs.map((r) => statedEnjoyment(r.answers!)).filter((v): v is number => v !== null));
  return { answers: rs.length, enjoy, sections: perPart("sections"), difficulty: perPart("difficulty") };
}

const REC_COPY: Record<Exclude<BadgeType, "FAST_PROGRESSION">, { title: string; action: string; node: NodeId; what: string }> = {
  CAMERA_PAN_LOOP: {
    title: "Players can't find the crate",
    action: "Add a visual landmark near the crate: contrast, light or a path that leads to it.",
    node: "discovery",
    what: "spun the camera or wandered",
  },
  LOW_AFFORDANCE: {
    title: "The crate looks like decoration",
    action: "Make interactive objects look different from scenery (B's rim light), or show a push prompt up close.",
    node: "affordance",
    what: "stood next to the crate without pushing",
  },
  GEOMETRY_SNAG: {
    title: "Players get stuck on the step to the star",
    action: "Smooth the step collider or add a ramp (as in B).",
    node: "progression",
    what: "held move but couldn't move",
  },
  CAUSAL_DISCONNECT: {
    title: "The plate-to-bridge link is invisible",
    action: "Show cause and effect: a glow line from plate to bridge, or a short camera pan when it rises.",
    node: "mechanics",
    what: "took over 6s to find the bridge",
  },
};

export function computeInsights(all: RunSummary[], source: RunSource | "all", store: "supabase" | "local"): PlaytestStats {
  const runs = all.filter((r) => source === "all" || r.source === source);
  const finished = runs.filter((r) => !r.live && r.analysis);
  const A = variantInsight("A", finished);
  const B = variantInsight("B", finished);

  const answered = finished.filter((r) => r.answers);
  const clean = answered.filter((r) => r.analysis!.clean);
  const meanEase = (rs: RunSummary[]) => mean(rs.map((r) => statedEase(r.answers!)).filter((v): v is number => v !== null));
  const saidVsDid = {
    rawEase: meanEase(answered),
    cleanEase: meanEase(clean),
    didEase: mean(finished.map((r) => r.analysis!.didEase)),
    inconsistent: answered.filter((r) => r.analysis!.inconsistent).length,
    careless: answered.filter((r) => r.analysis!.careless).length,
  };

  const ratings = { A: ratingInsight("A", clean), B: ratingInsight("B", clean) };

  let detection: PlaytestStats["detection"] = null;
  const sims = finished.filter((r) => r.source === "sim" && r.answers);
  if (sims.length) {
    detection = { tp: 0, fp: 0, fn: 0, tn: 0 };
    for (const r of sims) {
      const truth = simUnreliable(r);
      const flagged = !r.analysis!.clean;
      if (truth && flagged) detection.tp++;
      else if (!truth && flagged) detection.fp++;
      else if (truth && !flagged) detection.fn++;
      else detection.tn++;
    }
  }

  const recommendations: Recommendation[] = [];
  for (const b of FRICTION) {
    const copy = REC_COPY[b as Exclude<BadgeType, "FAST_PROGRESSION">];
    const worst = Math.max(A.badgeRate[b], B.badgeRate[b]);
    if (worst < 0.1) continue;
    const priority = worst >= 0.35 ? "P1" : worst >= 0.2 ? "P2" : "P3";
    const fixed = A.badgeRate[b] - B.badgeRate[b] >= 0.15;
    const part = SECTIONS.find((s) => s.node === copy.node)!;
    const [hardA, hardB] = [ratings.A.difficulty[part.id], ratings.B.difficulty[part.id]];
    const [funA, funB] = [ratings.A.sections[part.id], ratings.B.sections[part.id]];
    const said =
      hardA === null || hardB === null || funA === null || funB === null
        ? ""
        : ` Players rated this part ${hardA.toFixed(1)} (A) vs ${hardB.toFixed(1)} (B) out of 5 for difficulty, and ${signed(funA, 1)} vs ${signed(funB, 1)} for enjoyment.`;
    recommendations.push({
      priority,
      title: copy.title,
      action: fixed ? `${copy.action} B's version already cuts it from ${pct(A.badgeRate[b])} to ${pct(B.badgeRate[b])}: ship it.` : copy.action,
      evidence: `${pct(A.badgeRate[b])} of A players vs ${pct(B.badgeRate[b])} of B ${copy.what}. Time on this step: ${secs(A.avgNodeMs[copy.node])} (A) vs ${secs(B.avgNodeMs[copy.node])} (B).${said}`,
      badge: b,
      severity: worst,
    });
  }
  if (saidVsDid.rawEase !== null && saidVsDid.cleanEase !== null && saidVsDid.rawEase - saidVsDid.cleanEase >= 0.3) {
    recommendations.push({
      priority: "P2",
      title: "Don't trust the raw ease rating",
      action: "Decide on the clean rating and the behaviour data, not the raw survey average.",
      evidence: `All ratings put ease at ${saidVsDid.rawEase.toFixed(1)}/5; clean ratings at ${saidVsDid.cleanEase.toFixed(1)}/5. ${saidVsDid.inconsistent} players rated it easy but played like it was hard.`,
      badge: null,
      severity: Math.min(1, (saidVsDid.rawEase - saidVsDid.cleanEase) / 2),
    });
  }
  // Smaller problems: still worth a line under the top 3
  for (const b of FRICTION) {
    const worst = Math.max(A.badgeRate[b], B.badgeRate[b]);
    if (worst >= 0.1 || worst < 0.04) continue;
    const copy = REC_COPY[b as Exclude<BadgeType, "FAST_PROGRESSION">];
    recommendations.push({
      priority: "P3",
      title: copy.title,
      action: copy.action,
      evidence: `${pct(A.badgeRate[b])} of A players vs ${pct(B.badgeRate[b])} of B ${copy.what}.`,
      badge: b,
      severity: worst,
    });
  }
  const worstFalls = Math.max(A.avgFalls, B.avgFalls);
  if (worstFalls >= 0.05) {
    recommendations.push({
      priority: "P3",
      title: "Players walk off the edge into the gap",
      focus: "falls",
      action: "Add a low rail or a lip along the plaza edge near the gap so a missed step isn't a respawn.",
      evidence: `${worstFalls.toFixed(2)} falls per player in the worse build (A ${A.avgFalls.toFixed(2)}, B ${B.avgFalls.toFixed(2)}).`,
      badge: null,
      severity: Math.min(1, worstFalls),
    });
  }
  const worstQuit = Math.max(1 - A.completionRate, 1 - B.completionRate);
  if (worstQuit >= 0.05) {
    recommendations.push({
      priority: worstQuit >= 0.2 ? "P2" : "P3",
      title: "Some players give up before the star",
      focus: "quit",
      action: "Watch the quit recordings: most stop at the first step that has no hint. Add a gentle nudge after 20 s without progress.",
      evidence: `${pct(1 - A.completionRate)} of A players and ${pct(1 - B.completionRate)} of B didn't finish.`,
      badge: null,
      severity: worstQuit,
    });
  }
  if (A.avgRedundancy - B.avgRedundancy >= 0.05) {
    recommendations.push({
      priority: "P3",
      title: "Players walk in circles before the crate",
      focus: "wander",
      action: "Guide the first walk: a light path or a pair of torches from spawn toward the crate.",
      evidence: `${pct(A.avgRedundancy)} of movement wasted in A vs ${pct(B.avgRedundancy)} in B.`,
      badge: null,
      severity: A.avgRedundancy,
    });
  }
  recommendations.sort((a, b) => a.priority.localeCompare(b.priority) || b.severity - a.severity);
  const top3 = recommendations.slice(0, 3);

  const frictionReductionPct =
    A.avgDurationMs && B.avgDurationMs ? Math.round(((A.avgDurationMs - B.avgDurationMs) / A.avgDurationMs) * 100) : null;

  let verdict: Omit<PlaytestStats["verdict"], "nextSteps">;
  const bWorst = Math.max(...FRICTION.map((b) => B.badgeRate[b]));
  if (finished.length < 10) verdict = { label: "Need more data", reason: `Only ${finished.length} finished runs so far.` };
  else if (B.completionRate < 0.6) verdict = { label: "Rework", reason: `Even with hints only ${pct(B.completionRate)} finish the level.` };
  else if ((frictionReductionPct ?? 0) >= 20 && B.completionRate >= A.completionRate && bWorst < 0.3)
    verdict = { label: "Ship B", reason: `B is ${frictionReductionPct}% faster to clear and ${pct(B.completionRate)} finish (A: ${pct(A.completionRate)}).` };
  else {
    const p = frictionReductionPct ?? 0;
    const speed = p > 0 ? `B is ${p}% faster to clear` : p < 0 ? `B is ${-p}% slower to clear` : "B clears no faster than A";
    verdict = { label: "Tweak", reason: `${speed}, and friction remains in ${pct(bWorst)} of B runs.` };
  }

  const live = runs.filter((r) => r.live && r.source === "real" && Date.now() - Date.parse(r.updatedAt) < 20000);

  return {
    generatedAt: new Date().toISOString(),
    source,
    store,
    totals: {
      runs: finished.length,
      clean: clean.length,
      flagged: answered.length - clean.length,
      live: live.length,
    },
    variants: { A, B },
    frictionReductionPct,
    saidVsDid,
    ratings,
    detection,
    recommendations: top3,
    moreRecommendations: recommendations.slice(3),
    fixesBy: { source: "rules", model: null, status: "off", note: "" },
    verdict: { ...verdict, nextSteps: nextSteps(verdict.label, top3, B) },
    runs: runs.slice(0, 40),
    liveRunId: live[0]?.id ?? null,
  };
}

function nextSteps(label: PlaytestStats["verdict"]["label"], recs: Recommendation[], B: VariantInsight): string[] {
  if (label === "Need more data") return ["Get at least 20 players through the level (QR or Discord link).", "Keep the A/B split even."];
  const steps: string[] = [];
  if (label === "Ship B") steps.push("Ship B's hints and ramp to the live build.");
  if (label === "Rework") steps.push("Rework the level layout before more polish: most players can't finish even with hints.");
  const leftover = FRICTION.filter((b) => B.badgeRate[b] >= 0.15);
  if (leftover.length) steps.push(`Still fix in B: ${leftover.map((b) => REC_COPY[b as Exclude<BadgeType, "FAST_PROGRESSION">].title.toLowerCase()).join("; ")}.`);
  if (recs[0]) steps.push(`Next test: change one thing at a time, starting with "${recs[0].title.toLowerCase()}", to see which hint matters most.`);
  steps.push("Re-run with 20+ new players and compare this round to the next.");
  return steps.slice(0, 4);
}
