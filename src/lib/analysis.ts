import { z } from "zod";
import { scoreResponse } from "./scoring";
import { MODULES, getModule } from "./survey";
import type { AiFlag, Analysis, ModuleId, Recommendation, ResponseRecord, Theme } from "./types";

// The "survey-analysis" rules live in this system prompt (plan section 9).
const SYSTEM_PROMPT = `You analyse beta-test survey answers for a small game studio.
The game is the fictional "Lanternreach". Modules: onboarding, levels, story, shop.

Tasks:
1. THEMES: group the open answers in each module into 1-3 themes. Count answers per theme. Quote 1-2 answers word for word.
2. RECOMMENDATIONS: 3-5 recommendations for the game team. Each one has the problem, evidence (1-2 player quotes, word for word),
   players affected (e.g. "23 of 61 answers"), a specific fix, and a priority: P1 = fix before launch, P2 = soon, P3 = nice to have.
   Rank by how many players are affected and how severe it is. Never invent quotes.
3. FLAGS: flag answers that are
   - "off_topic": does not answer the question asked (e.g. "it was fine i guess" when asked where they got stuck), or
   - "inconsistent": contradicts the player's own ratings (e.g. rates a level Excellent but describes rage-quitting it).
   Only flag clear cases. Specific, on-topic criticism is NOT a flag.

Reply with JSON only, matching:
{"themes":[{"moduleId":"levels","theme":"...","count":3,"quotes":["..."]}],
 "recommendations":[{"problem":"...","evidence":["..."],"playersAffected":"...","fix":"...","priority":"P1"}],
 "flags":[{"ref":"r12","moduleId":"levels","flag":"off_topic","detail":"short reason"}]}`;

const moduleIdSchema = z.enum(["onboarding", "levels", "story", "shop"]);
const AiSchema = z.object({
  themes: z.array(
    z.object({ moduleId: moduleIdSchema, theme: z.string(), count: z.number(), quotes: z.array(z.string()) }),
  ),
  recommendations: z.array(
    z.object({
      problem: z.string(),
      evidence: z.array(z.string()),
      playersAffected: z.string(),
      fix: z.string(),
      priority: z.enum(["P1", "P2", "P3"]),
    }),
  ),
  flags: z
    .array(
      z.object({
        ref: z.string(),
        moduleId: moduleIdSchema,
        flag: z.enum(["off_topic", "inconsistent"]),
        detail: z.string(),
      }),
    )
    .default([]),
});

const PER_MODULE_LIMIT = 40;

interface Line {
  ref: string;
  responseId: string;
  moduleId: ModuleId;
  text: string;
  ratings: string;
}

function collectLines(rows: ResponseRecord[]): Line[] {
  const lines: Line[] = [];
  let n = 0;
  for (const def of MODULES) {
    const openQ = def.questions.find((q) => q.kind === "open")!;
    const ratingQs = def.questions.filter((q) => q.kind === "rating");
    let count = 0;
    for (const r of rows) {
      const ans = r.modules[def.id];
      if (!ans || count >= PER_MODULE_LIMIT) continue;
      const text = String(ans.answers[openQ.id] ?? "").trim();
      if (!text) continue;
      const ratings = ratingQs
        .map((q) => `${q.prompt} ${q.options?.[Number(ans.answers[q.id]) - 1] ?? "?"}`)
        .join("; ");
      lines.push({ ref: `r${++n}`, responseId: r.id, moduleId: def.id, text, ratings });
      count++;
    }
  }
  return lines;
}

function buildUserPrompt(lines: Line[]): string {
  return MODULES.map((def) => {
    const openQ = def.questions.find((q) => q.kind === "open")!;
    const ls = lines.filter((l) => l.moduleId === def.id);
    return `## Module ${def.id}: question "${openQ.prompt}"\n` +
      ls.map((l) => `${l.ref} [${l.ratings}] "${l.text}"`).join("\n");
  }).join("\n\n");
}

function extractJson(s: string): unknown {
  const start = s.indexOf("{");
  const end = s.lastIndexOf("}");
  if (start < 0 || end < 0) throw new Error("Model returned no JSON");
  return JSON.parse(s.slice(start, end + 1));
}

export interface AnalysisRun {
  analysis: Analysis;
  updated: ResponseRecord[]; // responses whose AI flags changed
}

/** Runs the AI analysis on responses that passed the rule-based checks. */
export async function runAnalysis(rows: ResponseRecord[]): Promise<AnalysisRun> {
  const candidates = rows.filter((r) => r.modulesCompleted > 0 && r.band !== "low");
  const apiKey = process.env.OPENROUTER_API_KEY;
  if (!apiKey) return { analysis: offlineAnalysis(candidates), updated: [] };

  const model = process.env.OPENROUTER_MODEL || "meta-llama/llama-3.3-70b-instruct";
  const lines = collectLines(candidates);

  const res = await fetch("https://openrouter.ai/api/v1/chat/completions", {
    method: "POST",
    headers: { Authorization: `Bearer ${apiKey}`, "Content-Type": "application/json" },
    body: JSON.stringify({
      model,
      temperature: 0.2,
      response_format: { type: "json_object" },
      messages: [
        { role: "system", content: SYSTEM_PROMPT },
        { role: "user", content: buildUserPrompt(lines) },
      ],
    }),
    signal: AbortSignal.timeout(60_000),
  });
  if (!res.ok) throw new Error(`OpenRouter ${res.status}: ${(await res.text()).slice(0, 300)}`);
  const json = await res.json();
  const parsed = AiSchema.parse(extractJson(json.choices?.[0]?.message?.content ?? ""));

  // Apply AI flags back onto responses and re-score them
  const byRef = new Map(lines.map((l) => [l.ref, l]));
  const flagsByResponse = new Map<string, AiFlag[]>();
  for (const f of parsed.flags) {
    const line = byRef.get(f.ref);
    if (!line) continue;
    const list = flagsByResponse.get(line.responseId) ?? [];
    list.push({ flag: f.flag, moduleId: line.moduleId, detail: `AI: ${f.detail}` });
    flagsByResponse.set(line.responseId, list);
  }
  const analysedIds = new Set(lines.map((l) => l.responseId));
  const updated: ResponseRecord[] = [];
  for (const r of candidates) {
    if (!analysedIds.has(r.id)) continue;
    const aiFlags = flagsByResponse.get(r.id) ?? [];
    if (aiFlags.length === 0 && r.aiFlags.length === 0) continue;
    const next = { ...r, aiFlags };
    updated.push({ ...next, ...scoreResponse(next), updatedAt: r.updatedAt });
  }

  return {
    analysis: {
      generatedAt: new Date().toISOString(),
      mode: "ai",
      model,
      themes: parsed.themes,
      recommendations: parsed.recommendations,
      aiFlagsApplied: parsed.flags.length,
    },
    updated,
  };
}

// ---------- Offline fallback (no API key): keyword themes, clearly labelled ----------

const KEYWORDS: Record<ModuleId, { theme: string; re: RegExp; fix: string }[]> = {
  onboarding: [
    { theme: "Lantern controls not explained", re: /lantern|light/i, fix: "Add a 10-second lantern prompt before the first dark area." },
    { theme: "Too much text, too early", re: /text|pop-?up|cutscene|skip/i, fix: "Cut tutorial pop-ups in the first 3 minutes; make the cutscene skippable." },
    { theme: "Crafting introduced too early", re: /craft/i, fix: "Move the crafting lesson to after the first material pickup." },
  ],
  levels: [
    { theme: "Level 2 bridge timing too strict", re: /bridge|jump|timing|window/i, fix: "Widen the jump window on the Ember Caverns bridges by about 100 ms and telegraph collapses earlier." },
    { theme: "Checkpoints too far apart", re: /checkpoint|redo|whole/i, fix: "Add a checkpoint before the lava section in Ember Caverns." },
    { theme: "Unclear safe platforms", re: /colou?r|safe|tell which/i, fix: "Increase contrast between safe and crumbling platforms." },
  ],
  story: [
    { theme: "Unclear motivation or villain", re: /why|motivation|villain|against/i, fix: "State Wren's goal in the opening scene and introduce the antagonist by the end of the beta." },
    { theme: "Wants more of favourite characters", re: /mire|tallis|more about/i, fix: "Give Mire and Tallis a side quest each." },
  ],
  shop: [
    { theme: "Prices high versus event income", re: /expensive|1200|price|grind/i, fix: "Raise Festival of Sparks Glimmer payouts or cut skin prices by about 30%." },
    { theme: "Wants small cosmetic bundles", re: /bundle|pack|cosmetic|£/i, fix: "Test a small cosmetic starter pack." },
  ],
};

function offlineAnalysis(rows: ResponseRecord[]): Analysis {
  const themes: Theme[] = [];
  const scored: { rec: Recommendation; weight: number }[] = [];

  for (const def of MODULES) {
    const openQ = def.questions.find((q) => q.kind === "open")!;
    const texts = rows
      .map((r) => String(r.modules[def.id]?.answers[openQ.id] ?? "").trim())
      .filter((t) => t.length >= 5);
    for (const k of KEYWORDS[def.id]) {
      const hits = texts.filter((t) => k.re.test(t));
      if (hits.length === 0) continue;
      const quotes = [...new Set(hits)].slice(0, 2);
      themes.push({ moduleId: def.id, theme: k.theme, count: hits.length, quotes });
      scored.push({
        weight: hits.length / Math.max(1, texts.length),
        rec: {
          problem: `${getModule(def.id).topic}: ${k.theme}`,
          evidence: quotes,
          playersAffected: `${hits.length} of ${texts.length} answers`,
          fix: k.fix,
          priority: "P3",
        },
      });
    }
  }

  scored.sort((a, b) => b.weight - a.weight);
  const recommendations = scored.slice(0, 5).map((s, i) => ({
    ...s.rec,
    priority: (i === 0 ? "P1" : i < 3 ? "P2" : "P3") as Recommendation["priority"],
  }));

  return {
    generatedAt: new Date().toISOString(),
    mode: "offline",
    model: null,
    themes,
    recommendations,
    aiFlagsApplied: 0,
  };
}
