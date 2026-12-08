"use client";

// Top-down pixel replay of one run, drawn from the movement samples.
// 3D (x, z) = tile (x, z), so this is the same level seen from above.
// A dashed box follows the player; badges flash on it when they're detected.

import { useEffect, useRef, useState } from "react";
import useSWR from "swr";
import { FRICTION } from "@/lib/playtest/detect";
import { PLATE, STAR, WORLD_D, WORLD_W, tileKind, type TileKind } from "@/lib/playtest/level";
import type { Badge, PlayRun, Sample } from "@/lib/playtest/types";

const TILE = 28; // px per world unit
const CELL = 0.5; // draw resolution in world units (half tiles)
const W = WORLD_W * TILE;
const H = WORLD_D * TILE;
const BADGE_SHOW_MS = 2500;

const fetcher = (url: string) => fetch(url).then((r) => r.json());

const TILE_COLORS: Record<TileKind, [string, string]> = {
  floor: ["#efe8dc", "#e7dfd1"],
  island: ["#efe8dc", "#e7dfd1"],
  void: ["#16213d", "#182544"],
  bridge: ["#d9c9a6", "#d2c19c"],
  dais: ["#dcd2bf", "#d5cab6"],
  ramp: ["#c9bb98", "#c3b592"],
  pillar: ["#8f8673", "#8f8673"],
  decor: ["#c6bba8", "#beb3a0"],
  plate: ["#7fd8c0", "#7fd8c0"],
};

function indexAt(samples: Sample[], t: number) {
  let lo = 0;
  let hi = samples.length - 1;
  while (lo < hi) {
    const mid = (lo + hi + 1) >> 1;
    if (samples[mid][0] <= t) lo = mid;
    else hi = mid - 1;
  }
  return lo;
}

function stateAt(samples: Sample[], t: number) {
  const i = indexAt(samples, t);
  const a = samples[i];
  const b = samples[Math.min(i + 1, samples.length - 1)];
  const f = b[0] > a[0] ? Math.min(1, Math.max(0, (t - a[0]) / (b[0] - a[0]))) : 0;
  const jump = Math.hypot(b[1] - a[1], b[2] - a[2]) > 1.5; // respawn: don't slide across the map
  const lerp = (k: number) => (jump ? a[k] : a[k] + (b[k] - a[k]) * f);
  return { i, x: lerp(1), z: lerp(2), y: lerp(3), cx: lerp(6), cz: lerp(7), moving: a[5] === 1 };
}

function drawMap(g: CanvasRenderingContext2D, run: PlayRun, t: number) {
  const plateOn = run.events.some((e) => e.type === "plate_on" && e.t <= t);
  for (let cx = 0; cx < WORLD_W / CELL; cx++) {
    for (let cz = 0; cz < WORLD_D / CELL; cz++) {
      const kind = tileKind((cx + 0.5) * CELL, (cz + 0.5) * CELL, run.variant, plateOn);
      const checker = (Math.floor(cx * CELL) + Math.floor(cz * CELL)) % 2;
      g.fillStyle = kind === "plate" && plateOn ? "#2dd4bf" : TILE_COLORS[kind][checker];
      g.fillRect(cx * CELL * TILE, cz * CELL * TILE, CELL * TILE, CELL * TILE);
    }
  }
  // star (pixel cross)
  const sx = Math.round(STAR.x * TILE);
  const sz = Math.round(STAR.z * TILE);
  g.fillStyle = run.events.some((e) => e.type === "star" && e.t <= t) ? "#6b5a2a" : "#f5c451";
  for (const [dx, dz, w, h] of [
    [-3, -9, 6, 18],
    [-9, -3, 18, 6],
    [-6, -6, 12, 12],
  ])
    g.fillRect(sx + dx, sz + dz, w, h);
  // plate ring
  g.strokeStyle = "#caa24a";
  g.lineWidth = 2;
  g.strokeRect(Math.floor(PLATE.x) * TILE + 2, Math.floor(PLATE.z) * TILE + 2, TILE - 4, TILE - 4);
}

function drawFrame(g: CanvasRenderingContext2D, run: PlayRun, t: number) {
  const s = run.samples;
  g.imageSmoothingEnabled = false;
  drawMap(g, run, t);
  if (!s.length) return null;
  const now = stateAt(s, t);

  // trail
  for (let k = 0; k <= now.i; k += 2) {
    const age = (now.i - k) / Math.max(1, now.i);
    g.fillStyle = `rgba(251, 122, 60, ${0.15 + 0.6 * (1 - age)})`;
    g.fillRect(Math.round(s[k][1] * TILE) - 2, Math.round(s[k][2] * TILE) - 2, 4, 4);
  }

  // badge pins where friction happened (so far)
  const seen = run.analysis?.badges.filter((b) => b.t0 <= t) ?? [];
  seen.forEach((b, n) => {
    const friction = FRICTION.includes(b.type);
    g.fillStyle = friction ? "#fb7a3c" : "#2dd4bf";
    g.fillRect(Math.round(b.x * TILE) - 5, Math.round(b.z * TILE) - 5, 10, 10);
    g.fillStyle = "#0b1020";
    g.font = "bold 9px ui-monospace, monospace";
    g.fillText(String(n + 1), Math.round(b.x * TILE) - 3, Math.round(b.z * TILE) + 3);
  });

  // crate
  const cx = Math.round((now.cx - 0.5) * TILE);
  const cz = Math.round((now.cz - 0.5) * TILE);
  g.fillStyle = run.variant === "A" ? "#d6ccbb" : "#b58553";
  g.fillRect(cx, cz, TILE, TILE);
  g.strokeStyle = run.variant === "A" ? "#bdb19c" : "#6f4a2a";
  g.lineWidth = 3;
  g.strokeRect(cx + 2, cz + 2, TILE - 4, TILE - 4);
  g.beginPath();
  g.moveTo(cx + TILE / 2, cz + 3);
  g.lineTo(cx + TILE / 2, cz + TILE - 3);
  g.stroke();

  // player
  const px = Math.round(now.x * TILE);
  const pz = Math.round(now.z * TILE);
  g.fillStyle = "#3b2a3a";
  g.fillRect(px - 8, pz - 8, 16, 16);
  g.fillStyle = now.y > 0.3 ? "#ffd1e4" : "#f4a7c8";
  g.fillRect(px - 6, pz - 6, 12, 12);

  // tracking box + active badge
  const active = [...(run.analysis?.badges ?? [])]
    .reverse()
    .find((b) => t >= b.t0 && t <= Math.max(b.t1, b.t0 + BADGE_SHOW_MS));
  const friction = active && FRICTION.includes(active.type);
  const color = !active ? "#334155" : friction ? "#ea580c" : "#0d9488";
  const half = 1.5 * TILE;
  g.setLineDash([6, 4]);
  g.lineWidth = 2.5;
  g.strokeStyle = color;
  g.strokeRect(px - half, pz - half, half * 2, half * 2);
  g.setLineDash([]);
  const label = active ? active.type : "TRACKING";
  g.font = "bold 11px ui-monospace, monospace";
  const lw = g.measureText(label).width + 10;
  const lx = Math.min(Math.max(px - half, 0), W - lw);
  const lz = pz - half - 18 < 0 ? pz + half + 2 : pz - half - 18;
  g.fillStyle = color;
  g.fillRect(lx, lz, lw, 16);
  g.fillStyle = "#ffffff";
  g.fillText(label, lx + 5, lz + 12);
  return active ?? null;
}

export default function PixelReplay({ runId, live }: { runId: string; live: boolean }) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const { data: run } = useSWR<PlayRun>(`/api/playtest/run?id=${runId}`, fetcher, { refreshInterval: live ? 1000 : 0 });
  const [playing, setPlaying] = useState(true);
  const [speed, setSpeed] = useState(2);
  const [t, setT] = useState(0);
  const [active, setActive] = useState<Badge | null>(null);
  const tRef = useRef(0);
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
      <div className="relative overflow-hidden rounded-xl border border-night-600 bg-night-950">
        <canvas ref={canvasRef} width={W} height={H} className="block h-auto w-full [image-rendering:pixelated]" />
        {live && (
          <span className="absolute left-3 top-3 flex items-center gap-1.5 rounded-full bg-bad px-2.5 py-0.5 text-xs font-bold text-white">
            <span className="h-1.5 w-1.5 animate-pulse rounded-full bg-white" /> LIVE
          </span>
        )}
        {!run && <p className="absolute inset-0 flex items-center justify-center text-sm text-slate-400">Loading run…</p>}
      </div>

      <div className="min-h-12 rounded-lg border border-night-700 bg-night-800 px-3 py-2 font-mono text-xs">
        {active ? (
          <span className={FRICTION.includes(active.type) ? "text-ember" : "text-clean"}>
            {active.type} · {active.node} · {active.detail}
          </span>
        ) : (
          <span className="text-slate-500">Tracking… badges appear here as they&apos;re detected</span>
        )}
      </div>

      {!live && (
        <div className="flex items-center gap-3 text-xs text-slate-300">
          <button onClick={() => setPlaying((p) => !p)} className="rounded-md border border-night-600 px-2.5 py-1 hover:border-gold/60">
            {playing ? "Pause" : "Play"}
          </button>
          {[1, 2, 4].map((s) => (
            <button
              key={s}
              onClick={() => setSpeed(s)}
              className={`rounded-md px-2 py-1 ${speed === s ? "bg-night-600 text-gold-soft" : "text-slate-400 hover:text-slate-200"}`}
            >
              {s}×
            </button>
          ))}
          <div className="relative flex-1">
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
              className="w-full accent-gold"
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
                  className={`absolute -top-2 h-2.5 w-2.5 -translate-x-1/2 ${FRICTION.includes(b.type) ? "bg-ember" : "bg-clean"}`}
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
