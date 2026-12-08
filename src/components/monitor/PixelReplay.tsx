"use client";

// Top-down pixel replay of one run, drawn from the movement samples.
// 3D (x, z) = tile (x, z), so this is the same level seen from above.
// A dashed box follows the player; badges flash on it when they're detected.

import { useEffect, useRef, useState } from "react";
import useSWR from "swr";
import { FRICTION } from "@/lib/playtest/detect";
import type { Badge, PlayRun } from "@/lib/playtest/types";
import { canvasSize, drawRun } from "./draw";

const TILE = 28; // px per world unit
const { w: W, h: H } = canvasSize(TILE);
const fetcher = (url: string) => fetch(url).then((r) => r.json());
const drawFrame = (g: CanvasRenderingContext2D, run: PlayRun, t: number) => drawRun(g, run, t, TILE, { labels: true });

export default function PixelReplay({ runId, live, startAt = 0 }: { runId: string; live: boolean; startAt?: number }) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const { data: run } = useSWR<PlayRun>(`/api/playtest/run?id=${runId}`, fetcher, { refreshInterval: live ? 1000 : 0 });
  const [playing, setPlaying] = useState(true);
  const [speed, setSpeed] = useState(4);
  const [t, setT] = useState(startAt);
  const [active, setActive] = useState<Badge | null>(null);
  const tRef = useRef(startAt);
  const end = run?.samples.length ? run.samples[run.samples.length - 1][0] : 0;

  useEffect(() => {
    if (!run || !canvasRef.current) return;
    const g = canvasRef.current.getContext("2d")!;
    let raf = 0;
    let last = performance.now();
    let hold = 0;
    const loop = (now: number) => {
      raf = requestAnimationFrame(loop);
      const dt = now - last;
      last = now;
      if (live) tRef.current = end; // follow the player in real time
      else if (playing) {
        if (tRef.current >= end) {
          hold += dt;
          if (hold > 1500) {
            tRef.current = 0;
            hold = 0;
          }
        } else tRef.current = Math.min(end, tRef.current + dt * speed);
      }
      setActive(drawFrame(g, run, tRef.current));
      setT(tRef.current);
    };
    raf = requestAnimationFrame(loop);
    return () => cancelAnimationFrame(raf);
  }, [run, playing, speed, live, end]);

  const badges = run?.analysis?.badges ?? [];

  return (
    <div className="space-y-3">
      <div className="relative overflow-hidden rounded-xl border border-line bg-page">
        <canvas ref={canvasRef} width={W} height={H} className="block h-auto w-full [image-rendering:pixelated]" />
        {live && (
          <span className="absolute left-3 top-3 flex items-center gap-1.5 rounded-full bg-bad px-2.5 py-0.5 text-xs font-bold text-white">
            <span className="h-1.5 w-1.5 animate-pulse rounded-full bg-white" /> LIVE
          </span>
        )}
        {!run && <p className="absolute inset-0 flex items-center justify-center text-sm text-slate-600">Loading run…</p>}
      </div>

      <p className="min-h-5 text-sm" aria-live="polite">
        {active ? (
          <span className={FRICTION.includes(active.type) ? "text-ember" : "text-clean"}>
            <span className="font-mono">{active.type}</span> · {active.detail}
          </span>
        ) : (
          <span className="text-slate-500">The dashed box follows the player. Issues are tagged as they happen.</span>
        )}
      </p>

      {!live && (
        <div className="flex flex-wrap items-center gap-3 text-xs text-slate-700">
          <button onClick={() => setPlaying((p) => !p)} className="rounded-md border border-line px-2.5 py-1 hover:border-gold/60">
            {playing ? "Pause" : "Play"}
          </button>
          {[1, 2, 4].map((s) => (
            <button
              key={s}
              onClick={() => setSpeed(s)}
              className={`rounded-md px-2 py-1 ${speed === s ? "bg-line text-gold-ink" : "text-slate-600 hover:text-slate-800"}`}
            >
              {s}×
            </button>
          ))}
          <div className="relative min-w-40 flex-1">
            <input
              type="range"
              min={0}
              max={Math.max(end, 1)}
              step={100}
              value={Math.round(t)}
              onChange={(e) => {
                tRef.current = Number(e.target.value);
                setPlaying(false);
              }}
              className="w-full accent-gold-ink"
              aria-label="Replay position"
            />
            {end > 0 &&
              badges.map((b, n) => (
                <button
                  key={n}
                  title={`${b.type}: ${b.detail}`}
                  onClick={() => {
                    tRef.current = b.t0;
                    setPlaying(false);
                  }}
                  style={{ left: `${(b.t0 / end) * 100}%` }}
                  className={`absolute -top-2.5 h-3 w-3.5 -translate-x-1/2 [clip-path:polygon(0_0,100%_0,50%_100%)] ${FRICTION.includes(b.type) ? "bg-ember" : "bg-clean"}`}
                />
              ))}
          </div>
          <span className="w-28 shrink-0 text-right font-mono">
            {(t / 1000).toFixed(1)} / {(end / 1000).toFixed(1)}s
          </span>
        </div>
      )}
    </div>
  );
}
