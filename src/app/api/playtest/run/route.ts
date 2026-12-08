import { z } from "zod";
import { analyzeRun } from "@/lib/playtest/detect";
import type { PlayRun } from "@/lib/playtest/types";
import { getStore } from "@/lib/store";

const SampleSchema = z.tuple([z.number(), z.number(), z.number(), z.number(), z.number(), z.union([z.literal(0), z.literal(1)]), z.number(), z.number()]);
const score = z.number().int().min(1).max(5);
const rating = z.number().int().min(-5).max(5);
const hard = z.number().int().min(0).max(5);
const Body = z.object({
  id: z.string().regex(/^run-[a-z0-9-]+$/).max(60),
  variant: z.enum(["A", "B"]),
  live: z.boolean(),
  samples: z.array(SampleSchema).max(20000),
  events: z
    .array(z.object({ t: z.number(), type: z.enum(["start", "crate_found", "push_start", "plate_on", "island_reached", "star", "fall", "interact_miss", "quit", "timeout"]), x: z.number(), z: z.number() }))
    .max(2000),
  answers: z
    .object({
      ease: score.optional(),
      enjoy: score.optional(),
      difficulty: z.object({ crate: hard, push: hard, cross: hard, star: hard }).partial().optional(),
      sections: z.object({ crate: rating, push: rating, cross: rating, star: rating }).partial().optional(),
      answerMs: z.number().min(0),
    })
    .nullable(),
});

// The game posts the whole run so far every ~2 s (live) and once at the end.
export async function POST(req: Request) {
  const parsed = Body.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return Response.json({ error: "Invalid run" }, { status: 400 });
  const b = parsed.data;
  const store = getStore();
  const prev = await store.getRun(b.id);
  const now = new Date().toISOString();
  const run: PlayRun = {
    id: b.id,
    source: "real",
    variant: b.variant,
    createdAt: prev?.createdAt ?? now,
    updatedAt: now,
    live: b.live,
    samples: b.samples,
    events: b.events,
    answers: b.answers,
    analysis: analyzeRun(b),
  };
  await store.upsertRuns([run]);
  return Response.json({ analysis: run.analysis });
}

// Full run with samples, for the replay: /api/playtest/run?id=...
export async function GET(req: Request) {
  const id = new URL(req.url).searchParams.get("id");
  if (!id) return Response.json({ error: "id required" }, { status: 400 });
  const run = await getStore().getRun(id);
  return run ? Response.json(run) : Response.json({ error: "Not found" }, { status: 404 });
}
