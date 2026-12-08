import { scoreResponse } from "./scoring";
import { MODULES, rotatedOrder } from "./survey";
import { CAREFUL_TEXT, GENERIC_TEXT, LAZY_TEXT } from "./textBank";
import type { ModuleAnswer, ModuleDef, ModuleId, Question, ResponseRecord } from "./types";

// Simulated players validate the DETECTOR, not the product. Variant B only:
// A/B evidence must come from real players.

type Persona = "careful" | "obvious_careless" | "subtle_careless" | "quitter" | "mixed";

const MIX: [Persona, number][] = [
  ["careful", 0.5],
  ["obvious_careless", 0.2],
  ["subtle_careless", 0.1], // designed to be partly missed by the rules
  ["quitter", 0.15],
  ["mixed", 0.05],
];

// Seeded RNG so a run is reproducible
function mulberry32(seed: number) {
  return () => {
    seed |= 0;
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

type Rng = () => number;
const pick = <T,>(rng: Rng, xs: T[]) => xs[Math.floor(rng() * xs.length)];
const between = (rng: Rng, lo: number, hi: number) => Math.round(lo + rng() * (hi - lo));
function weighted(rng: Rng, weights: number[]): number {
  let x = rng() * weights.reduce((a, b) => a + b, 0);
  for (let i = 0; i < weights.length; i++) if ((x -= weights[i]) < 0) return i + 1;
  return weights.length;
}

// Careful players' rating distributions (1..5). Level 2 overall mean ≈ 3.2.
const CAREFUL_RATING: Record<string, number[]> = {
  lvl_l2_overall: [0.05, 0.2, 0.35, 0.3, 0.1],
  lvl_l2_difficulty: [0.02, 0.05, 0.3, 0.4, 0.23],
  default: [0.05, 0.15, 0.35, 0.3, 0.15],
};

type Style = "careful" | "obvious" | "subtle";

function answerModule(rng: Rng, def: ModuleDef, style: Style, fastReader: boolean): ModuleAnswer {
  const answers: Record<string, string | number> = {};
  const timingsMs: Record<string, number> = {};
  for (const q of def.questions) {
    answers[q.id] = answerQuestion(rng, def.id, q, style);
    timingsMs[q.id] = timing(rng, q, style, fastReader);
  }
  return { moduleId: def.id, answers, timingsMs, completedAt: new Date().toISOString() };
}

function answerQuestion(rng: Rng, mod: ModuleId, q: Question, style: Style): string | number {
  const opts = q.options ?? [];
  if (style === "obvious") {
    if (q.kind === "choice") return opts[0];
    if (q.kind === "open") return pick(rng, LAZY_TEXT);
    return 5;
  }
  if (style === "subtle") {
    if (q.kind === "choice") return pick(rng, opts);
    if (q.kind === "open") return pick(rng, GENERIC_TEXT);
    return between(rng, 1, 5);
  }
  // careful
  if (q.kind === "attention") return rng() < 0.97 ? q.correct! : 3;
  if (q.kind === "rating") return weighted(rng, CAREFUL_RATING[q.id] ?? CAREFUL_RATING.default);
  if (q.kind === "choice") {
    if (q.id === "lvl_stuck") return rng() < 0.6 ? opts[1] : pick(rng, opts);
    return pick(rng, opts);
  }
  return rng() < 0.05 ? pick(rng, ["no", "ok"]) : pick(rng, CAREFUL_TEXT[mod]);
}

function timing(rng: Rng, q: Question, style: Style, fastReader: boolean): number {
  if (style === "obvious") return between(rng, 400, 1200);
  if (style === "subtle") return between(rng, 2200, 3800);
  if (fastReader) return between(rng, 1200, 2000);
  if (q.kind === "open") return between(rng, 12000, 40000);
  return between(rng, 3000, 8000);
}

function personaFor(i: number, n: number): Persona {
  // Deterministic split by index so the mix is exact
  let acc = 0;
  for (const [p, share] of MIX) {
    acc += share * n;
    if (i < Math.round(acc)) return p;
  }
  return "careful";
}

export function simulatePlayers(n = 200, seed = 42): ResponseRecord[] {
  const rng = mulberry32(seed);
  const now = Date.now();
  const out: ResponseRecord[] = [];

  for (let i = 0; i < n; i++) {
    const persona = personaFor(i, n);
    const order = rotatedOrder(i);
    const fastModule = persona === "careful" && rng() < 0.05 ? between(rng, 0, 3) : -1;

    const modules: Partial<Record<ModuleId, ModuleAnswer>> = {};
    order.forEach((id, pos) => {
      if (persona === "quitter" && pos >= 2) return;
      const def = MODULES.find((m) => m.id === id)!;
      const style: Style =
        persona === "obvious_careless" ? "obvious"
        : persona === "subtle_careless" ? "subtle"
        : persona === "mixed" && pos >= 2 ? "obvious"
        : "careful";
      modules[id] = answerModule(rng, def, style, pos === fastModule);
    });

    const createdAt = new Date(now - between(rng, 5, 180) * 60_000);
    const base = {
      modules,
      aiFlags: [],
    };
    const score = scoreResponse(base);
    out.push({
      id: `sim-${seed}-${i}`,
      createdAt: createdAt.toISOString(),
      updatedAt: new Date(createdAt.getTime() + between(rng, 1, 6) * 60_000).toISOString(),
      source: "sim",
      variant: "B",
      moduleOrder: order,
      modules,
      modulesCompleted: Object.keys(modules).length,
      ...score,
      aiFlags: [],
      simIsCareless: persona === "obvious_careless" || persona === "subtle_careless" || persona === "mixed",
      persona,
    });
  }
  return out;
}
