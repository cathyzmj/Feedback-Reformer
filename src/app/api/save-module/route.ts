import { z } from "zod";
import { scoreResponse } from "@/lib/scoring";
import { getStore } from "@/lib/store";
import { MODULE_REWARD, MODULES } from "@/lib/survey";
import type { ModuleAnswer, SaveModulesResponse } from "@/lib/types";

const ModuleAnswerSchema = z.object({
  moduleId: z.enum(["onboarding", "levels", "story", "shop"]),
  answers: z.record(z.string(), z.union([z.string().max(2000), z.number()])),
  timingsMs: z.record(z.string(), z.number().min(0).max(3_600_000)),
  completedAt: z.string(),
});
const BodySchema = z.object({
  responseId: z.string().min(1),
  modules: z.array(ModuleAnswerSchema).min(1).max(4),
});

// Saves one (B) or all (A) modules, then re-scores the whole response.
export async function POST(req: Request) {
  const parsed = BodySchema.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return Response.json({ error: "Invalid body" }, { status: 400 });

  const store = getStore();
  const rec = await store.getResponse(parsed.data.responseId);
  if (!rec || rec.source !== "real") return Response.json({ error: "Unknown response" }, { status: 404 });

  const modules = { ...rec.modules };
  for (const m of parsed.data.modules) modules[m.moduleId] = m as ModuleAnswer;

  const next = { ...rec, modules, modulesCompleted: Object.keys(modules).length, updatedAt: new Date().toISOString() };
  const scored = { ...next, ...scoreResponse(next) };
  await store.upsertResponses([scored]);

  const res: SaveModulesResponse = {
    effortScore: scored.effortScore,
    band: scored.band,
    modulesCompleted: scored.modulesCompleted,
    rewardEarned: scored.modulesCompleted * MODULE_REWARD,
    bonusUnlocked: scored.modulesCompleted >= MODULES.length && scored.band === "careful",
  };
  return Response.json(res);
}
