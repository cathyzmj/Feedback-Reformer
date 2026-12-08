import {
  CAREFUL_MIN,
  LAZY_OPEN_MIN_CHARS,
  LOW_MAX,
  MODULES,
  SPEEDING_MS_PER_QUESTION,
} from "./survey";
import type { EffortBand, FlagHit, ModuleId, ResponseRecord } from "./types";

// Deterministic, explainable effort score (plan section 4.4).
// Rewards depend on effort only, never on what the player says.

const PENALTY = {
  straight_lining: 25,
  speeding: 25,
  attention_failed: 40,
  lazy_open: 15,
  off_topic: 15,
  inconsistent: 15,
} as const;

export function bandFor(score: number): EffortBand {
  if (score >= CAREFUL_MIN) return "careful";
  if (score >= LOW_MAX) return "check";
  return "low";
}

export interface ScoreResult {
  effortScore: number | null;
  band: EffortBand | null;
  flags: FlagHit[];
}

export function scoreResponse(r: Pick<ResponseRecord, "modules" | "aiFlags">): ScoreResult {
  const done = MODULES.filter((m) => r.modules[m.id]);
  if (done.length === 0) return { effortScore: null, band: null, flags: [] };

  const flags: FlagHit[] = [];
  const ratings: number[] = [];

  for (const def of done) {
    const ans = r.modules[def.id]!;

    // Speeding: average time per question in this module
    const times = def.questions.map((q) => ans.timingsMs[q.id] ?? 0);
    const avg = times.reduce((a, b) => a + b, 0) / Math.max(1, times.length);
    if (avg < SPEEDING_MS_PER_QUESTION) {
      flags.push({
        flag: "speeding",
        moduleId: def.id,
        detail: `Speeding · ${(avg / 1000).toFixed(1)} s/question in ${def.topic}`,
        penalty: PENALTY.speeding,
      });
    }

    for (const q of def.questions) {
      const v = ans.answers[q.id];
      if (q.kind === "rating" && typeof v === "number") ratings.push(v);
      if (q.kind === "attention" && v !== q.correct) {
        flags.push({
          flag: "attention_failed",
          moduleId: def.id,
          detail: "Failed the attention check",
          penalty: PENALTY.attention_failed,
        });
      }
      if (q.kind === "open") {
        const text = String(v ?? "").trim();
        if (text.length < LAZY_OPEN_MIN_CHARS) {
          flags.push({
            flag: "lazy_open",
            moduleId: def.id,
            detail: `Lazy answer “${text || "(empty)"}” in ${def.topic}`,
            penalty: PENALTY.lazy_open,
          });
        }
      }
    }
  }

  // Straight-lining across the whole survey (needs >= 3 ratings to mean anything)
  if (ratings.length >= 3 && ratings.every((x) => x === ratings[0])) {
    flags.push({
      flag: "straight_lining",
      moduleId: null,
      detail: `Straight-lining · all ${ratings.length} ratings = ${ratings[0]}`,
      penalty: PENALTY.straight_lining,
    });
  }

  for (const f of r.aiFlags ?? []) {
    if (!r.modules[f.moduleId]) continue;
    flags.push({ flag: f.flag, moduleId: f.moduleId, detail: f.detail, penalty: PENALTY[f.flag] });
  }

  const score = Math.max(0, 100 - flags.reduce((s, f) => s + f.penalty, 0));
  return { effortScore: score, band: bandFor(score), flags };
}

/** Short reason for the live feed: the biggest penalty, or a positive note. */
export function headlineReason(flags: FlagHit[], band: EffortBand | null): string {
  if (!band) return "Started";
  if (flags.length === 0) return "Careful answers";
  const worst = [...flags].sort((a, b) => b.penalty - a.penalty)[0];
  return flags.length > 1 ? `${worst.detail} (+${flags.length - 1} more)` : worst.detail;
}

export function moduleCount(modules: Partial<Record<ModuleId, unknown>>): number {
  return Object.keys(modules).length;
}
