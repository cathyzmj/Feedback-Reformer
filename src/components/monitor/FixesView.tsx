"use client";

// Screen 3: the top 3 fixes, each with a short looping cut from a recording that
// shows the problem. Everything else is listed underneath.

import { useEffect, useRef } from "react";
import useSWR from "swr";
import type { FixesSource, PlayRun, PlaytestStats, Recommendation, RunSummary } from "@/lib/playtest/types";
import { canvasSize, drawRun } from "./draw";
import { fetcher, pct, secs } from "./labels";
import type { Open } from "./Wall";

const TILE = 18;
const SIZE = canvasSize(TILE);
const MAX_CLIP_MS = 12000;

type Cut = { run: RunSummary; from: number; to: number };

/** A typical example of the problem: build A first, and the one of median length, not the most extreme. */
function representative(runs: RunSummary[], rec: Recommendation): Cut | null {
  const pool = runs.filter((r) => r.analysis).sort((a, b) => a.id.localeCompare(b.id, "en", { numeric: true }));
  const preferA = <T extends { run: RunSummary }>(xs: T[]) => (xs.some((x) => x.run.variant === "A") ? xs.filter((x) => x.run.variant === "A") : xs);
  const median = (xs: (Cut & { size: number })[]) => {
    const s = preferA(xs).sort((a, b) => a.size - b.size);
    return s.length ? s[Math.floor(s.length / 2)] : null;
  };
  const cut = (run: RunSummary, from: number, to: number, size: number) => {
    const start = Math.max(0, from);
    return { run, from: start, to: Math.min(run.analysis!.durationMs, start + MAX_CLIP_MS, to), size };
  };

  if (rec.badge) {
    return median(
      pool.flatMap((run) => {
        const b = run.analysis!.badges.find((x) => x.type === rec.badge);
        return b ? [cut(run, b.t0 - 2000, Math.max(b.t1, b.t0 + 3000) + 1500, b.t1 - b.t0)] : [];
      }),
    );
  }
  if (rec.focus === "falls" || rec.focus === "quit") {
    const type = rec.focus === "falls" ? "fall" : "quit";
    return median(
      pool.flatMap((run) => {
        const e = run.events.find((x) => x.type === type);
        return e ? [cut(run, e.t - 6000, e.t + 2500, e.t)] : [];
      }),
    );
  }
  if (rec.focus === "wander") return median(pool.map((run) => cut(run, 0, MAX_CLIP_MS, run.analysis!.pathRedundancy)));
  // Fixes about trusting ratings: someone who said it was easy and struggled
  return median(
    pool.flatMap((run) => {
      const b = run.analysis!.badges.find((x) => x.type !== "FAST_PROGRESSION");
      return run.analysis!.inconsistent && b ? [cut(run, b.t0 - 2000, b.t1 + 1500, b.t1 - b.t0)] : [];
    }),
  );
}

export default function FixesView({ stats, runs, onOpen }: { stats: PlaytestStats; runs: RunSummary[]; onOpen: Open }) {
  const top = stats.recommendations.map((rec) => ({ rec, cut: representative(runs, rec) }));
  const others = (stats.moreRecommendations ?? []).map((rec) => ({ rec, cut: representative(runs, rec) }));
  const ids = [...new Set(top.flatMap((x) => (x.cut ? [x.cut.run.id] : [])))].join(",");
  const { data: traces } = useSWR<PlayRun[]>(ids ? `/api/playtest/runs?ids=${ids}` : null, fetcher, { revalidateOnFocus: false });

  if (!top.length) return <p className="text-slate-600">No problem affects more than 10% of players yet.</p>;
  return (
    <div className="space-y-8">
      <div>
        <h2 className="font-display text-2xl font-bold">Fix these first</h2>
        <ol className="mt-4 grid grid-cols-1 gap-4 lg:grid-cols-3">
          {top.map(({ rec, cut }, i) => (
            <li key={rec.title} className={`flex min-w-0 flex-col overflow-hidden rounded-2xl border-2 bg-surface ${i === 0 ? "border-ember" : "border-line"}`}>
              <div className="relative bg-[#cfe2f3]">
                {cut ? <Clip run={traces?.find((r) => r.id === cut.run.id)} from={cut.from} to={cut.to} /> : <p className="p-8 text-center text-sm">No recording yet</p>}
                <span className="absolute left-2 top-2 rounded-lg bg-ink px-2.5 py-0.5 font-display text-lg font-bold text-white">{i + 1}</span>
              </div>
              <div className="flex flex-1 flex-col gap-2 p-4">
                <h3 className="text-lg font-bold leading-snug">{rec.title}</h3>
                {rec.badge && (
                  <p className="tabular-nums">
                    <span className="text-3xl font-bold text-ember">{pct(stats.variants.A.badgeRate[rec.badge])}</span>
                    <span className="mx-1.5 text-slate-500">of A →</span>
                    <span className="text-3xl font-bold text-clean">{pct(stats.variants.B.badgeRate[rec.badge])}</span>
                    <span className="ml-1.5 text-slate-500">of B</span>
                  </p>
                )}
                <p className="text-sm text-slate-800">{rec.action}</p>
                <p className="text-sm text-slate-600">{rec.evidence}</p>
                {cut && (
                  <button onClick={() => onOpen(cut.run.id, cut.from)} className="mt-auto w-fit rounded-full bg-gold px-4 py-1.5 text-sm font-semibold text-ink hover:bg-gold-soft">
                    Watch the recording · build {cut.run.variant} at {secs(cut.from)}
                  </button>
                )}
              </div>
            </li>
          ))}
        </ol>
        <FixesBy by={stats.fixesBy} />
      </div>

      {others.length > 0 && (
        <div>
          <h2 className="text-sm font-semibold text-slate-800">Also worth fixing</h2>
          <ul className="mt-2 divide-y divide-line border-y border-line">
            {others.map(({ rec, cut }) => (
              <li key={rec.title} className="grid items-center gap-x-4 gap-y-1 py-3 text-sm sm:grid-cols-[minmax(0,1fr)_minmax(0,1.4fr)_auto]">
                <p className="font-semibold">{rec.title}</p>
                <p className="text-slate-600">{rec.evidence}</p>
                {cut ? (
                  <button onClick={() => onOpen(cut.run.id, cut.from)} className="w-fit rounded-full border border-line bg-surface px-3 py-1 hover:border-gold">
                    Watch
                  </button>
                ) : (
                  <span />
                )}
              </li>
            ))}
          </ul>
        </div>
      )}
    </div>
  );
}

/** A looping cut of one recording, from just before the problem to just after. */
function Clip({ run, from, to }: { run: PlayRun | undefined; from: number; to: number }) {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const g = ref.current?.getContext("2d");
    if (!g || !run) return;
    let raf = 0;
    const began = performance.now();
    const length = to - from + 4000; // played at 4x, holding the last frame for a second
    const loop = (now: number) => {
      raf = requestAnimationFrame(loop);
      const t = from + (Math.max(0, now - began) * 4) % length;
      drawRun(g, run, Math.min(t, to), TILE, { from });
    };
    raf = requestAnimationFrame(loop);
    return () => cancelAnimationFrame(raf);
  }, [run, from, to]);
  return <canvas ref={ref} width={SIZE.w} height={SIZE.h} className="block h-auto w-full [image-rendering:pixelated]" />;
}

/** One quiet line saying who wrote the fixes: the AI model, or the rules (and why). */
function FixesBy({ by }: { by: FixesSource }) {
  const model = by.model?.split("/").pop() ?? "AI";
  const text =
    by.source === "ai"
      ? `Written by AI (${model}) from the playtest numbers${by.status === "updating" ? " · updating with new runs…" : ""}. Every figure is checked against the data.`
      : by.status === "writing"
        ? `Written from rules for now · AI (${model}) is writing a new version…`
        : `Written from rules${by.note ? ` · ${by.note}` : ""}.`;
  return <p className="mt-3 text-xs text-slate-500">{text}</p>;
}
