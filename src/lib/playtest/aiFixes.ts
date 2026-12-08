// An LLM (via OpenRouter) writes the top 3 fixes from the aggregated playtest numbers.
// Server-only. The rule-based fixes in insights.ts stay as the fallback and as
// the drafts the model works from, so a missing key never breaks the demo.
//
// Guard rails:
// - The model only sees aggregated numbers (no player data).
// - Every number in the model's text must appear in the facts we sent; otherwise
//   the AI version is thrown away and the rule-based fixes are shown.
// - Results are saved in the store (Supabase analysis_cache, one row per source) per data
//   fingerprint, so every server instance on Vercel shows the same version, and they're
//   regenerated at most once a minute, so 2-second polling never means 2-second API calls.

import { z } from "zod";
import type { Store } from "../store";
import { SECTIONS, signed } from "./questions";
import type { BadgeType, FixesSource, PlaytestStats, Recommendation, Variant } from "./types";

// OpenRouter models. Any model that supports JSON output works. The backup is tried when the
// main model errors, times out, returns bad JSON or uses numbers that aren't in the data.
const aiModel = () => process.env.OPENROUTER_MODEL || "deepseek/deepseek-v4.1-flash-1017";
const backupModel = () => process.env.OPENROUTER_BACKUP_MODEL || "qwen/qwen4-max";
const models = () => [...new Set([aiModel(), backupModel()].filter(Boolean))];
const MIN_GAP_MS = 60_000;
const STALE_ATTEMPT_MS = 90_000; // an instance that started writing but never finished
const SLOT = { all: 101, sim: 102, real: 103 } as const; // analysis_cache ids (1 is the old survey)
const OFF_AFTER_AUTH_ERROR_MS = 10 * 60_000;

const FixSchema = z.object({
  fixes: z.array(
    z.object({
      badge: z.enum(["CAMERA_PAN_LOOP", "LOW_AFFORDANCE", "GEOMETRY_SNAG", "CAUSAL_DISCONNECT", "NONE"]),
      title: z.string(),
      action: z.string(),
      evidence: z.string(),
    }),
  ),
});

const SYSTEM = `You are a games user researcher writing for a small indie studio that just ran an A/B playtest of one puzzle level.
Build A has no hints. Build B adds a glowing rim on the crate, a glow line from the pressure plate to the bridge, and a ramp onto the star platform.

Write the 3 fixes the studio should make next, most important first, using only the facts you are given.
- title: the player problem in plain words, at most 8 words, no jargon or badge codes.
- action: one or two sentences with a concrete level-design change a designer could make this week. Say whether B already solves it.
- evidence: one sentence citing the numbers that justify it.
- badge: the friction badge the fix addresses, or NONE.
Use only numbers that appear in the facts, written exactly as they appear there. Do not estimate, round differently or invent figures.
If fewer than 3 problems are well supported, the third fix may be about trusting behaviour over raw survey ratings.

Reply with JSON only, in this shape:
{"fixes":[{"badge":"CAMERA_PAN_LOOP|LOW_AFFORDANCE|GEOMETRY_SNAG|CAUSAL_DISCONNECT|NONE","title":"...","action":"...","evidence":"..."}]}`;

/** What's saved in the store, shared by every server instance. */
type Shared = {
  fixes: Recommendation[] | null; // latest good AI version
  fixesKey: string | null; // the data fingerprint those fixes were written for
  model: string | null;
  attemptKey: string | null; // fingerprint of the latest attempt (running, done or failed)
  attemptAt: number;
  error: string | null; // why the latest attempt failed
};
const EMPTY: Shared = { fixes: null, fixesKey: null, model: null, attemptKey: null, attemptAt: 0, error: null };

let inflight: Promise<void> | null = null;
let offUntil = 0;
let offReason = "";

const pct = (x: number) => `${Math.round(x * 100)}%`;
const secs = (ms: number | null) => (ms === null ? "n/a" : `${(ms / 1000).toFixed(1)}s`);

/** The facts the model may use, as plain lines with pre-formatted numbers. */
function factsFor(s: PlaytestStats): string {
  const { A, B } = s.variants;
  const lines = [
    `Finished runs: ${s.totals.runs} (A ${A.runs}, B ${B.runs}).`,
    `Median clear time: A ${secs(A.avgDurationMs)}, B ${secs(B.avgDurationMs)}. B is ${s.frictionReductionPct ?? 0}% faster.`,
    `Finished the level: A ${pct(A.completionRate)}, B ${pct(B.completionRate)}.`,
    `Wasted movement (path redundancy): A ${pct(A.avgRedundancy)}, B ${pct(B.avgRedundancy)}.`,
    `Time on each step, A vs B: find crate ${secs(A.avgNodeMs.discovery)} vs ${secs(B.avgNodeMs.discovery)}; start pushing ${secs(A.avgNodeMs.affordance)} vs ${secs(B.avgNodeMs.affordance)}; plate to crossing ${secs(A.avgNodeMs.mechanics)} vs ${secs(B.avgNodeMs.mechanics)}; reach the star ${secs(A.avgNodeMs.progression)} vs ${secs(B.avgNodeMs.progression)}.`,
    `Share of players with each friction badge, A vs B:`,
    `- CAMERA_PAN_LOOP (spun the camera or wandered before finding the crate): ${pct(A.badgeRate.CAMERA_PAN_LOOP)} vs ${pct(B.badgeRate.CAMERA_PAN_LOOP)}`,
    `- LOW_AFFORDANCE (stood by the crate without pushing, or pressed interact on it): ${pct(A.badgeRate.LOW_AFFORDANCE)} vs ${pct(B.badgeRate.LOW_AFFORDANCE)}`,
    `- GEOMETRY_SNAG (held move but stuck, at the step up to the star): ${pct(A.badgeRate.GEOMETRY_SNAG)} vs ${pct(B.badgeRate.GEOMETRY_SNAG)}`,
    `- CAUSAL_DISCONNECT (plate pressed, over 6s to find the rising bridge): ${pct(A.badgeRate.CAUSAL_DISCONNECT)} vs ${pct(B.badgeRate.CAUSAL_DISCONNECT)}`,
  ];
  const e = s.saidVsDid;
  if (e.rawEase !== null && e.cleanEase !== null && e.didEase !== null) {
    lines.push(
      `How easy players' difficulty ratings make the level sound (out of 5): all answers ${e.rawEase.toFixed(1)}, clean answers ${e.cleanEase.toFixed(1)}, behaviour-based ${e.didEase.toFixed(1)}. ${e.inconsistent} players rated it easy but struggled; ${e.careless} rushed the ratings.`,
    );
  }
  const said = (v: Variant) => SECTIONS.map((x) => (s.ratings[v].sections[x.id] === null ? "" : `${x.label.toLowerCase()} ${signed(s.ratings[v].sections[x.id]!, 1)}`)).filter(Boolean).join("; ");
  if (said("A") && said("B")) lines.push(`How much players enjoyed each part, on a -5 to +5 scale (clean answers). A: ${said("A")}. B: ${said("B")}.`);
  const hardest = (v: Variant) => SECTIONS.map((x) => (s.ratings[v].difficulty[x.id] === null ? "" : `${x.label.toLowerCase()} ${s.ratings[v].difficulty[x.id]!.toFixed(1)}`)).filter(Boolean).join("; ");
  if (hardest("A") && hardest("B")) lines.push(`How hard players found each part, 0 to 5 (clean answers). A: ${hardest("A")}. B: ${hardest("B")}.`);
  lines.push("", "Rule-based draft fixes (rewrite and re-rank as you see fit):");
  for (const r of s.recommendations) lines.push(`- ${r.title}. ${r.action} Evidence: ${r.evidence}`);
  return lines.join("\n");
}

/** Numbers in the model's text must all come from the facts. */
function numbersOk(fixes: { title: string; action: string; evidence: string }[], facts: string): boolean {
  const allowed = new Set(facts.match(/\d+(?:\.\d+)?/g) ?? []);
  ["1", "2", "3"].forEach((n) => allowed.add(n));
  return fixes.every((f) => (`${f.title} ${f.action} ${f.evidence}`.match(/\d+(?:\.\d+)?/g) ?? []).every((n) => allowed.has(n)));
}

function fingerprint(s: PlaytestStats): string {
  const { A, B } = s.variants;
  return JSON.stringify([s.source, s.totals.runs, A.badgeRate, B.badgeRate, A.avgDurationMs, B.avgDurationMs, s.saidVsDid.cleanEase, s.ratings]);
}

/** Pull the JSON object out of a reply that may have text or code fences around it. */
function extractJson(text: string): unknown {
  text = text.replace(/<think>[\s\S]*?<\/think>/g, ""); // reasoning models may think out loud first
  const a = text.indexOf("{");
  const b = text.lastIndexOf("}");
  if (a < 0 || b <= a) throw new Error("No JSON in response");
  return JSON.parse(text.slice(a, b + 1));
}

class AuthError extends Error {}

/** One model, one try. Throws on anything we can't use. */
async function ask(model: string, facts: string, apiKey: string): Promise<Recommendation[]> {
  // Reasoning off keeps a reply to a few seconds; some models (e.g. MiniMax) refuse that, so retry with it on.
  let res = await post(model, facts, apiKey, true);
  if (res.status === 400 && /reasoning/i.test(await res.clone().text())) res = await post(model, facts, apiKey, false);
  if (res.status === 401 || res.status === 403) throw new AuthError("OpenRouter rejected the API key");
  if (res.status === 429) throw new Error("rate limited");
  if (!res.ok) throw new Error(`OpenRouter ${res.status}`);
  const json = await res.json();
  const parsed = FixSchema.parse(extractJson(json.choices?.[0]?.message?.content ?? ""));
  if (parsed.fixes.length < 1) throw new Error("no fixes in response");
  const top = parsed.fixes.slice(0, 3);
  if (!numbersOk(top, facts)) throw new Error("used numbers not in the data");
  return top.map((f, i) => ({
    priority: (["P1", "P2", "P3"] as const)[i],
    title: f.title,
    action: f.action,
    evidence: f.evidence,
    badge: f.badge === "NONE" ? null : (f.badge as BadgeType),
    severity: 1 - i / 3,
  }));
}

function post(model: string, facts: string, apiKey: string, reasoningOff: boolean) {
  return fetch("https://openrouter.ai/api/v1/chat/completions", {
    method: "POST",
    headers: { Authorization: `Bearer ${apiKey}`, "Content-Type": "application/json", "X-Title": "Breadcrumb" },
    body: JSON.stringify({
      model,
      temperature: 0.2,
      response_format: { type: "json_object" },
      ...(reasoningOff ? { reasoning: { enabled: false } } : {}),
      messages: [
        { role: "system", content: SYSTEM },
        { role: "user", content: facts },
      ],
    }),
    signal: AbortSignal.timeout(45_000),
  });
}

/** Try the main model, then the backup, and save the result for every instance. */
async function generate(s: PlaytestStats, key: string, apiKey: string, store: Store, slot: number, base: Shared) {
  const facts = factsFor(s);
  const errors: string[] = [];
  for (const model of models()) {
    try {
      const fixes = await ask(model, facts, apiKey);
      await store.setShared(slot, { ...base, fixes, fixesKey: key, model, error: null } satisfies Shared);
      return;
    } catch (err) {
      if (err instanceof AuthError) {
        offUntil = Date.now() + OFF_AFTER_AUTH_ERROR_MS;
        offReason = err.message;
        errors.push(err.message);
        break;
      }
      const reason = err instanceof Error ? (err.name === "TimeoutError" ? "timed out" : err.message) : "unknown error";
      errors.push(`${model.split("/").pop()}: ${reason}`);
    }
  }
  await store.setShared(slot, { ...base, error: errors.join("; ") } satisfies Shared).catch(() => undefined);
}

/**
 * Returns the AI fixes when ready, otherwise the rule-based ones, and starts a background
 * rewrite when the data has changed. Never waits for the model.
 */
export async function aiFixes(
  s: PlaytestStats,
  store: Store,
): Promise<{ fixes: Recommendation[]; by: FixesSource; pending?: Promise<void> }> {
  const rules = { fixes: s.recommendations, by: { source: "rules", model: null, status: "off", note: "" } as FixesSource };
  if (process.env.FEEBACKER_AI === "off") return { ...rules, by: { ...rules.by, note: "AI turned off (FEEBACKER_AI=off)" } };
  if (s.totals.runs < 10 || s.recommendations.length === 0) return { ...rules, by: { ...rules.by, note: "Not enough runs for AI yet" } };
  const apiKey = process.env.OPENROUTER_API_KEY;
  if (!apiKey) return { ...rules, by: { ...rules.by, note: "AI off: no OPENROUTER_API_KEY" } };
  if (Date.now() < offUntil) return { ...rules, by: { ...rules.by, note: `AI off: ${offReason}` } };

  const key = fingerprint(s);
  const slot = SLOT[s.source];
  let sh: Shared;
  try {
    sh = { ...EMPTY, ...((await store.getShared(slot)) as Partial<Shared> | null) };
  } catch {
    return { ...rules, by: { ...rules.by, status: "error", note: "AI unavailable: couldn't read the shared cache" } };
  }

  const now = Date.now();
  const fresh = sh.fixesKey === key;
  const running = sh.attemptKey === key && !fresh && !sh.error && now - sh.attemptAt < STALE_ATTEMPT_MS;
  const triedThis = sh.attemptKey === key && (fresh || !!sh.error || running);
  let pending: Promise<void> | undefined;
  if (!fresh && !triedThis && !inflight && (!sh.fixes || now - sh.attemptAt > MIN_GAP_MS)) {
    // Claim the attempt first so other instances don't write their own version meanwhile.
    const base: Shared = { ...sh, attemptKey: key, attemptAt: now, error: null };
    try {
      await store.setShared(slot, base);
      inflight = generate(s, key, apiKey, store, slot, base).finally(() => (inflight = null));
      pending = inflight; // the route keeps the function alive for it (serverless)
    } catch {
      /* couldn't claim; another poll will try */
    }
  }

  if (sh.fixes) {
    return { fixes: sh.fixes, by: { source: "ai", model: sh.model ?? aiModel(), status: fresh ? "ready" : "updating", note: "" }, pending };
  }
  if (pending || running) return { ...rules, by: { source: "rules", model: aiModel(), status: "writing", note: "AI is writing the fixes" }, pending };
  return { ...rules, by: { ...rules.by, status: "error", note: `AI unavailable: ${sh.error ?? "not started yet"}` } };
}
