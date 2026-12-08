"use client";

// Screen 1: twenty players replaying at once (rows 1-2 build A, rows 3-4 build B)
// with a shared clock, or the full list. The right column is the data arriving as
// that clock runs, in two equal halves: the numbers, then every event as it happens.

import { useEffect, useMemo, useRef, useState } from "react";
import useSWR from "swr";
import { FRICTION } from "@/lib/playtest/detect";
import { pickFeatured, simOrder } from "@/lib/playtest/roster";
import type { PlayRun, RunSummary, Variant } from "@/lib/playtest/types";
import { canvasSize, drawRun, runEnd } from "./draw";
import { BADGE_LABELS, EVENT_LABELS, fetcher, secs } from "./labels";

const TILE = 12;
const SIZE = canvasSize(TILE);
const PER_GROUP = 10;
const VARIANTS: Variant[] = ["A", "B"];
const GROUP_NAME = { A: "Group A · no hints", B: "Group B · hints" } as const;

export type Open = (id: string, startAt?: number) => void;
type Entry = { run: RunSummary; label: string };

const stuckBadges = (r: RunSummary) => r.analysis?.badges.filter((b) => FRICTION.includes(b.type)) ?? [];

/** Everyone in one build: live player and your own run first, then the simulated players. */
function lineUp(runs: RunSummary[], variant: Variant, liveId: string | null, myId: string | null): Entry[] {
  const featured = variant === "A" ? (pickFeatured(runs, "A")?.id ?? null) : null;
  const numbered = new Map(simOrder(runs, variant, null).map((r, i) => [r.id, `${variant}${String(i + 1).padStart(2, "0")}`]));
  const sims = simOrder(runs, variant, featured).map((run) => ({ run, label: numbered.get(run.id)! }));
  const reals = runs
    .filter((r) => r.source === "real" && r.variant === variant && r.analysis)
    .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt))
    .map((run) => ({ run, label: run.id === myId ? "You" : "Real" }));
  const pinned = reals.filter((e) => e.run.id === liveId || e.run.id === myId);
  return [...pinned, ...sims, ...reals.filter((e) => !pinned.includes(e))];
}

function tally(rs: RunSummary[], t: number) {
  const times: number[] = [];
  let stuck = 0;
  let stuckNow = 0;
  let done = 0;
  let falls = 0;
  for (const r of rs) {
    const a = r.analysis;
    if (!a) continue;
    times.push(Math.min(t, a.durationMs));
    const bs = stuckBadges(r);
    stuck += bs.filter((b) => b.t0 <= t).length;
    if (t < a.durationMs && bs.some((b) => b.t0 <= t && t <= b.t1)) stuckNow++;
    if (a.completed && a.durationMs <= t) done++;
    falls += r.events.filter((e) => e.type === "fall" && e.t <= t).length;
  }
  times.sort((x, y) => x - y);
  const mid = times.length >> 1;
  const typical = !times.length ? 0 : times.length % 2 ? times[mid] : (times[mid - 1] + times[mid]) / 2; // median
  return { n: rs.length, typical, stuck, stuckNow, done, falls };
}

export default function Wall({ runs, liveId, myId, onOpen }: { runs: RunSummary[]; liveId: string | null; myId: string | null; onOpen: Open }) {
  const [view, setView] = useState<"grid" | "list">("grid");
  const [scope, setScope] = useState<"all" | "screen">("all");
  const [page, setPage] = useState(0);
  const [playing, setPlaying] = useState(true);
  const [speed, setSpeed] = useState(4);
  const [clock, setClock] = useState(0);
  const tRef = useRef(0);
  const canvases = useRef(new Map<string, HTMLCanvasElement>());

  const groups = useMemo(() => ({ A: lineUp(runs, "A", liveId, myId), B: lineUp(runs, "B", liveId, myId) }), [runs, liveId, myId]);
  const pages = Math.max(1, Math.ceil(Math.max(groups.A.length, groups.B.length) / PER_GROUP));
  const at = Math.min(page, pages - 1);
  const shown = {
    A: groups.A.slice(at * PER_GROUP, (at + 1) * PER_GROUP),
    B: groups.B.slice(at * PER_GROUP, (at + 1) * PER_GROUP),
  };
  const visible = [...shown.A, ...shown.B];
  const ids = visible.map((e) => e.run.id).join(",");

  const { data: traces } = useSWR<PlayRun[]>(ids ? `/api/playtest/runs?ids=${ids}` : null, fetcher, { revalidateOnFocus: false, keepPreviousData: true });
  const liveOnScreen = liveId && visible.some((e) => e.run.id === liveId) ? liveId : null;
  const { data: liveRun } = useSWR<PlayRun>(liveOnScreen ? `/api/playtest/run?id=${liveOnScreen}` : null, fetcher, { refreshInterval: 1000 });
  const byId = useMemo(() => {
    const m = new Map((traces ?? []).map((r) => [r.id, r]));
    if (liveRun?.samples) m.set(liveRun.id, liveRun);
    return m;
  }, [traces, liveRun]);

  const counted = scope === "all" ? groups : shown;
  const end = Math.max(0, ...[...counted.A, ...counted.B].filter((e) => e.run.id !== liveId).map((e) => e.run.analysis?.durationMs ?? 0));

  // One clock for every tile
  useEffect(() => {
    let raf = 0;
    let last = performance.now();
    let pushed = 0;
    const loop = (now: number) => {
      raf = requestAnimationFrame(loop);
      const dt = Math.min(100, Math.max(0, now - last));
      last = now;
      if (playing) tRef.current = Math.min(end, tRef.current + dt * speed);
      for (const [id, canvas] of canvases.current) {
        const run = byId.get(id);
        const g = canvas.getContext("2d");
        if (!run || !g) continue;
        drawRun(g, run, id === liveId ? runEnd(run) : Math.min(tRef.current, runEnd(run)), TILE);
      }
      if (now - pushed > 100) {
        pushed = now;
        setClock(tRef.current);
      }
    };
    raf = requestAnimationFrame(loop);
    return () => cancelAnimationFrame(raf);
  }, [byId, playing, speed, end, liveId, view]);

  const restart = () => {
    tRef.current = 0;
    setClock(0);
    setPlaying(true);
  };
  const goPage = (p: number) => {
    setPage((p + pages) % pages);
    restart();
  };

  const feed = visible
    .flatMap(({ run, label }) => [
      ...stuckBadges(run).map((b) => ({ t: b.t0, run, label, text: BADGE_LABELS[b.type], bad: true })),
      ...run.events
        .filter((e) => e.type !== "start")
        .map((e) => ({ t: e.t, run, label, text: EVENT_LABELS[e.type as Exclude<typeof e.type, "start">], bad: e.type === "fall" || e.type === "quit" })),
    ])
    .filter((x) => x.t <= clock)
    .sort((a, b) => b.t - a.t)
    .slice(0, 60);

  const a = tally(counted.A.map((e) => e.run), clock);
  const b = tally(counted.B.map((e) => e.run), clock);
  const rows: [string, string, string][] = [
    ["Typical time in level", secs(a.typical), secs(b.typical)],
    ["Times stuck", String(a.stuck), String(b.stuck)],
    ["Stuck right now", String(a.stuckNow), String(b.stuckNow)],
    ["Reached the star", `${a.done}/${a.n}`, `${b.done}/${b.n}`],
    ["Falls", String(a.falls), String(b.falls)],
  ];

  const pill = (on: boolean) => `rounded-full px-3 py-1 ${on ? "bg-ink text-white" : "text-slate-600 hover:text-slate-900"}`;

  return (
    <div className="grid h-full min-h-0 grid-cols-1 gap-4 overflow-y-auto lg:grid-cols-[minmax(0,65fr)_minmax(0,35fr)] lg:overflow-hidden">
      <section className="flex min-h-0 min-w-0 flex-col gap-2">
        <div className="flex flex-wrap items-center gap-2 text-sm">
          <div className="flex rounded-full border border-line bg-surface p-0.5" role="group" aria-label="View">
            <button className={pill(view === "grid")} aria-pressed={view === "grid"} onClick={() => setView("grid")}>
              Grid
            </button>
            <button className={pill(view === "list")} aria-pressed={view === "list"} onClick={() => setView("list")}>
              List
            </button>
          </div>
          <button onClick={() => (clock >= end ? restart() : setPlaying((p) => !p))} className="rounded-full border border-line bg-surface px-3 py-1 hover:border-gold">
            {clock >= end && end > 0 ? "Replay" : playing ? "Pause" : "Play"}
          </button>
          {[1, 2, 4].map((s) => (
            <button key={s} onClick={() => setSpeed(s)} aria-pressed={speed === s} className={`rounded-md px-2 py-0.5 ${speed === s ? "bg-line font-semibold" : "text-slate-600"}`}>
              {s}×
            </button>
          ))}
          <span className="ml-1 font-mono tabular-nums text-slate-700">{secs(clock)}</span>
          <div className="ml-auto flex items-center gap-2 text-slate-600">
            <button onClick={() => goPage(at - 1)} aria-label="Previous 10 players" className="rounded-md border border-line bg-surface px-2 py-0.5 hover:border-gold">
              ‹
            </button>
            <span className="tabular-nums">
              Players {at * PER_GROUP + 1}–{Math.min((at + 1) * PER_GROUP, Math.max(groups.A.length, groups.B.length))} of {Math.max(groups.A.length, groups.B.length)} per group
            </span>
            <button onClick={() => goPage(at + 1)} aria-label="Next 10 players" className="rounded-md border border-line bg-surface px-2 py-0.5 hover:border-gold">
              ›
            </button>
          </div>
        </div>

        {view === "grid" ? (
          VARIANTS.map((v) => (
            <div key={v} className="flex min-h-0 flex-1 flex-col gap-1">
              <p className={`text-xs font-bold ${v === "A" ? "text-ember" : "text-clean"}`}>{GROUP_NAME[v]}</p>
              <div className="grid min-h-0 flex-1 grid-cols-2 gap-1.5 sm:grid-cols-5 lg:grid-rows-2">
                {shown[v].map(({ run, label }) => {
                  const dur = run.analysis?.durationMs ?? 0;
                  const live = run.id === liveId;
                  const t = live ? Infinity : clock;
                  const bs = stuckBadges(run);
                  const now = t < dur ? bs.find((x) => x.t0 <= t && t <= x.t1) : undefined;
                  const count = bs.filter((x) => x.t0 <= t).length;
                  const over = !live && clock >= dur;
                  return (
                    <button
                      key={run.id}
                      onClick={() => onOpen(run.id)}
                      title={`${label}: open the full recording`}
                      className={`flex min-h-0 min-w-0 flex-col overflow-hidden rounded-lg border-2 bg-surface text-left ${now ? "border-ember" : "border-line hover:border-gold"}`}
                    >
                      <canvas
                        ref={(el) => {
                          if (el) canvases.current.set(run.id, el);
                          return () => void canvases.current.delete(run.id);
                        }}
                        width={SIZE.w}
                        height={SIZE.h}
                        className="min-h-0 w-full flex-1 bg-[#cfe2f3] object-contain [image-rendering:pixelated]"
                      />
                      <span className="flex shrink-0 items-center justify-between gap-1 px-1.5 py-0.5 text-[11px] tabular-nums">
                        <b className={label === "You" || label === "Real" ? "text-gold-ink" : ""}>{label}</b>
                        <span className={`truncate ${now ? "font-semibold text-ember" : "text-slate-600"}`}>
                          {now
                            ? BADGE_LABELS[now.type]
                            : live
                              ? "live"
                              : over
                                ? run.analysis?.completed
                                  ? `★ ${secs(dur)}`
                                  : "stopped"
                                : secs(clock)}
                        </span>
                        <span className={count ? "font-semibold text-ember" : "text-slate-400"}>{count}×</span>
                      </span>
                    </button>
                  );
                })}
              </div>
            </div>
          ))
        ) : (
          <div className="min-h-0 flex-1 overflow-auto rounded-xl border border-line bg-surface">
            <table className="w-full text-left text-sm">
              <thead className="sticky top-0 bg-muted text-xs text-slate-600">
                <tr>
                  {["Player", "Group", "Result", "Time", "Times stuck", "Main problem"].map((h) => (
                    <th key={h} className="px-3 py-2 font-medium">
                      {h}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {[...groups.A, ...groups.B].map(({ run, label }) => {
                  const bs = stuckBadges(run);
                  return (
                    <tr key={run.id} onClick={() => onOpen(run.id)} className="cursor-pointer border-t border-line hover:bg-muted">
                      <td className="px-3 py-1.5 font-semibold">
                        <button>{label}</button>
                      </td>
                      <td className={`px-3 py-1.5 font-bold ${run.variant === "A" ? "text-ember" : "text-clean"}`}>{run.variant}</td>
                      <td className="px-3 py-1.5">{run.id === liveId ? "Playing now" : run.analysis?.completed ? "Reached star" : "Stopped"}</td>
                      <td className="px-3 py-1.5 tabular-nums">{secs(run.analysis?.durationMs)}</td>
                      <td className="px-3 py-1.5 tabular-nums">{bs.length}</td>
                      <td className="px-3 py-1.5 text-slate-600">{bs[0] ? BADGE_LABELS[bs[0].type] : "None"}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </section>

      <aside className="flex min-h-[420px] min-w-0 flex-col overflow-hidden rounded-xl border border-line bg-surface lg:min-h-0">
        <div className="flex min-h-0 flex-col border-b border-line p-3 lg:flex-1 lg:basis-0">
          <div className="mb-2 flex items-center justify-between gap-2 text-xs">
            <p className="text-base font-semibold">Live numbers</p>
            <div className="flex rounded-full border border-line p-0.5" role="group" aria-label="Which players the numbers count">
              <button className={pill(scope === "all")} aria-pressed={scope === "all"} onClick={() => setScope("all")}>
                All players
              </button>
              <button className={pill(scope === "screen")} aria-pressed={scope === "screen"} onClick={() => setScope("screen")}>
                These {visible.length}
              </button>
            </div>
          </div>
          <div className="min-h-0 flex-1 overflow-y-auto">
            <table className="h-full w-full tabular-nums">
              <thead>
                <tr className="text-sm">
                  <th />
                  <th className="w-32 text-right font-bold text-ember">A</th>
                  <th className="w-32 text-right font-bold text-clean">B</th>
                </tr>
              </thead>
              <tbody>
                {rows.map(([label, x, y], i) => {
                  // sized by screen height, so the five rows fill their half
                  const size = i < 2 ? "text-[clamp(1.75rem,5.5vh,3.25rem)]" : "text-[clamp(1.25rem,3.5vh,2rem)]";
                  return (
                    <tr key={label} className="border-t border-line">
                      <th className="py-1 text-left text-sm font-normal text-slate-700">{label}</th>
                      <td className={`text-right font-bold leading-none text-ember ${size}`}>{x}</td>
                      <td className={`text-right font-bold leading-none text-clean ${size}`}>{y}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
        <div className="flex min-h-0 flex-1 basis-0 flex-col">
          <p className="px-3 pt-2 text-xs font-semibold text-slate-600">As it happens · players on screen</p>
          <ul className="min-h-0 flex-1 overflow-y-auto px-1 pb-2 pt-1">
            {feed.length === 0 && <li className="px-2 py-1 text-xs text-slate-500">Waiting for the first moves…</li>}
            {feed.map((x) => (
              <li key={`${x.run.id}-${x.t}-${x.text}`}>
                <button onClick={() => onOpen(x.run.id, Math.max(0, x.t - 2000))} className="grid w-full grid-cols-[3rem_2.5rem_minmax(0,1fr)] gap-2 rounded px-2 py-0.5 text-left text-xs hover:bg-muted">
                  <span className="tabular-nums text-slate-500">{secs(x.t)}</span>
                  <b className={x.run.variant === "A" ? "text-ember" : "text-clean"}>{x.label}</b>
                  <span className={x.bad ? "font-semibold text-bad" : "text-slate-700"}>{x.text}</span>
                </button>
              </li>
            ))}
          </ul>
        </div>
      </aside>
    </div>
  );
}
