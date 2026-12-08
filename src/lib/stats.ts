import { headlineReason } from "./scoring";
import {
  LEVEL2_DIFFICULTY_ID,
  LEVEL2_FINE_THRESHOLD,
  LEVEL2_RATING_ID,
  MODULES,
} from "./survey";
import type {
  DetectionStats,
  ResponseRecord,
  SourceFilter,
  Stats,
  Variant,
  VariantStats,
} from "./types";

const TOTAL_MODULES = MODULES.length;
const isLow = (r: ResponseRecord) => r.band === "low";

function openLengths(r: ResponseRecord): number[] {
  const out: number[] = [];
  for (const def of MODULES) {
    const ans = r.modules[def.id];
    if (!ans) continue;
    for (const q of def.questions) {
      if (q.kind === "open") out.push(String(ans.answers[q.id] ?? "").trim().length);
    }
  }
  return out;
}

function variantStats(rows: ResponseRecord[]): VariantStats {
  const started = rows.length;
  const completedAny = rows.filter((r) => r.modulesCompleted > 0).length;
  const completedAll = rows.filter((r) => r.modulesCompleted >= TOTAL_MODULES).length;
  const flagged = rows.filter(isLow).length;
  const cleanComplete = rows.filter((r) => r.modulesCompleted >= TOTAL_MODULES && !isLow(r)).length;
  const lens = rows.flatMap(openLengths);
  return {
    started,
    completedAny,
    completedAll,
    flagged,
    cleanComplete,
    cleanPerTester: started ? cleanComplete / started : 0,
    avgOpenLength: lens.length ? lens.reduce((a, b) => a + b, 0) / lens.length : 0,
  };
}

const mean = (xs: number[]) => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : null);

export function computeStats(
  all: ResponseRecord[],
  source: SourceFilter,
  store: Stats["store"],
): Stats {
  const rows = source === "all" ? all : all.filter((r) => r.source === source);
  // A/B evidence comes from REAL players only: simulated rows are B-only by design
  const real = all.filter((r) => r.source === "real");
  const byVariant = (v: Variant) => real.filter((r) => r.variant === v);

  // Money shot: Level 2 overall rating, before vs after removing low-effort responses
  const answered = rows.filter((r) => typeof r.modules.levels?.answers[LEVEL2_RATING_ID] === "number");
  const clean = answered.filter((r) => !isLow(r));
  const rating = (r: ResponseRecord) => r.modules.levels!.answers[LEVEL2_RATING_ID] as number;
  const tooHard = clean.filter((r) => Number(r.modules.levels!.answers[LEVEL2_DIFFICULTY_ID]) >= 4).length;

  // Detection accuracy: simulated rows only (they carry ground truth)
  const sim = all.filter((r) => r.source === "sim" && r.modulesCompleted > 0 && r.simIsCareless !== null);
  const d: DetectionStats = { truePositive: 0, falseNegative: 0, falsePositive: 0, trueNegative: 0, detectionRate: null, falsePositiveRate: null };
  for (const r of sim) {
    const caught = isLow(r);
    if (r.simIsCareless) {
      if (caught) d.truePositive++;
      else d.falseNegative++;
    } else if (caught) d.falsePositive++;
    else d.trueNegative++;
  }
  const pos = d.truePositive + d.falseNegative;
  const neg = d.falsePositive + d.trueNegative;
  d.detectionRate = pos ? d.truePositive / pos : null;
  d.falsePositiveRate = neg ? d.falsePositive / neg : null;

  // Funnel: how many players completed each module, by position in their order
  const funnel = MODULES.map((m, i) => ({
    moduleId: m.id,
    label: `Module ${i + 1}`,
    A: byVariant("A").filter((r) => r.modulesCompleted > i).length,
    B: byVariant("B").filter((r) => r.modulesCompleted > i).length,
  }));

  const feed = rows.slice(0, 20).map((r) => ({
    id: r.id,
    at: r.updatedAt,
    variant: r.variant,
    source: r.source,
    modulesCompleted: r.modulesCompleted,
    effortScore: r.effortScore,
    band: r.band,
    reason: headlineReason(r.flags, r.band),
  }));

  return {
    generatedAt: new Date().toISOString(),
    source,
    store,
    totals: {
      all: all.length,
      real: all.filter((r) => r.source === "real").length,
      sim: all.filter((r) => r.source === "sim").length,
    },
    variants: { A: variantStats(byVariant("A")), B: variantStats(byVariant("B")) },
    level2: {
      rawMean: mean(answered.map(rating)),
      cleanMean: mean(clean.map(rating)),
      rawN: answered.length,
      cleanN: clean.length,
      threshold: LEVEL2_FINE_THRESHOLD,
      tooHardShareClean: clean.length ? tooHard / clean.length : null,
    },
    quality: {
      answered: rows.filter((r) => r.modulesCompleted > 0).length,
      flagged: rows.filter(isLow).length,
    },
    detection: d,
    funnel,
    feed,
  };
}
