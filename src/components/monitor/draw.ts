// Top-down pixel drawing of one run at time t, at any tile size. Used by the
// 5 x 4 wall of mini monitors, the fix clips and the full replay.
// 3D (x, z) = tile (x, z), so this is the same level seen from above.

import { FRICTION } from "@/lib/playtest/detect";
import { PLATE, STAR, WORLD_D, WORLD_W, tileKind, type TileKind } from "@/lib/playtest/level";
import type { Badge, PlayRun, Sample } from "@/lib/playtest/types";

export const BADGE_SHOW_MS = 2500;
const CELL = 0.5; // draw resolution in world units (half tiles)

const TILE_COLORS: Record<TileKind, [string, string]> = {
  floor: ["#efe8dc", "#e7dfd1"],
  island: ["#efe8dc", "#e7dfd1"],
  void: ["#cfe2f3", "#c8ddf0"],
  bridge: ["#d9c9a6", "#d2c19c"],
  dais: ["#dcd2bf", "#d5cab6"],
  ramp: ["#c9bb98", "#c3b592"],
  pillar: ["#8f8673", "#8f8673"],
  decor: ["#c6bba8", "#beb3a0"],
  plate: ["#7fd8c0", "#7fd8c0"],
};

export type DrawableRun = Pick<PlayRun, "variant" | "samples" | "events" | "analysis">;

export const canvasSize = (tile: number) => ({ w: WORLD_W * tile, h: WORLD_D * tile });

// The map only changes when the plate goes down, so cache it per variant / plate / size.
const bgCache = new Map<string, HTMLCanvasElement>();
function background(variant: PlayRun["variant"], plateOn: boolean, tile: number) {
  const key = `${variant}${plateOn ? 1 : 0}${tile}`;
  const hit = bgCache.get(key);
  if (hit) return hit;
  const c = document.createElement("canvas");
  const { w, h } = canvasSize(tile);
  c.width = w;
  c.height = h;
  const g = c.getContext("2d")!;
  for (let cx = 0; cx < WORLD_W / CELL; cx++) {
    for (let cz = 0; cz < WORLD_D / CELL; cz++) {
      const kind = tileKind((cx + 0.5) * CELL, (cz + 0.5) * CELL, variant, plateOn);
      const checker = (Math.floor(cx * CELL) + Math.floor(cz * CELL)) % 2;
      g.fillStyle = kind === "plate" && plateOn ? "#2dd4bf" : TILE_COLORS[kind][checker];
      g.fillRect(Math.floor(cx * CELL * tile), Math.floor(cz * CELL * tile), Math.ceil(CELL * tile), Math.ceil(CELL * tile));
    }
  }
  g.strokeStyle = "#caa24a";
  g.lineWidth = Math.max(1, tile / 14);
  g.strokeRect(Math.floor(PLATE.x) * tile + 2, Math.floor(PLATE.z) * tile + 2, tile - 4, tile - 4);
  bgCache.set(key, c);
  return c;
}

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

export function stateAt(samples: Sample[], t: number) {
  const i = indexAt(samples, t);
  const a = samples[i];
  const b = samples[Math.min(i + 1, samples.length - 1)];
  const f = b[0] > a[0] ? Math.min(1, Math.max(0, (t - a[0]) / (b[0] - a[0]))) : 0;
  const jump = Math.hypot(b[1] - a[1], b[2] - a[2]) > 1.5; // respawn: don't slide across the map
  const lerp = (k: number) => (jump ? a[k] : a[k] + (b[k] - a[k]) * f);
  return { i, x: lerp(1), z: lerp(2), y: lerp(3), cx: lerp(6), cz: lerp(7), moving: a[5] === 1 };
}

/** The badge to show at t: the latest one that started and is still on screen. */
export function activeBadge(run: DrawableRun, t: number): Badge | null {
  const bs = run.analysis?.badges ?? [];
  for (let k = bs.length - 1; k >= 0; k--) {
    const b = bs[k];
    if (t >= b.t0 && t <= Math.max(b.t1, b.t0 + BADGE_SHOW_MS)) return b;
  }
  return null;
}

/**
 * Draw the run at time t. `from` fades the trail before that time (for clips).
 * `labels` draws the badge name on the tracking box (only legible at big sizes).
 */
export function drawRun(g: CanvasRenderingContext2D, run: DrawableRun, t: number, tile: number, opts: { labels?: boolean; from?: number } = {}) {
  const s = run.samples;
  const k = tile / 28; // sizes below were designed at 28 px per tile
  g.imageSmoothingEnabled = false;
  const plateOn = run.events.some((e) => e.type === "plate_on" && e.t <= t);
  g.drawImage(background(run.variant, plateOn, tile), 0, 0);
  const { w: W } = canvasSize(tile);

  // star (pixel cross)
  const sx = Math.round(STAR.x * tile);
  const sz = Math.round(STAR.z * tile);
  g.fillStyle = run.events.some((e) => e.type === "star" && e.t <= t) ? "#6b5a2a" : "#f5c451";
  for (const [dx, dz, w, h] of [
    [-3, -9, 6, 18],
    [-9, -3, 18, 6],
    [-6, -6, 12, 12],
  ])
    g.fillRect(sx + dx * k, sz + dz * k, w * k, h * k);
  if (!s.length) return null;
  const now = stateAt(s, t);

  // trail
  const dot = Math.max(2, Math.round(4 * k));
  const from = opts.from ?? 0;
  if (tile < 20) {
    // Small maps: a solid line reads as a trajectory, scattered dots don't
    g.strokeStyle = run.variant === "A" ? "#ea580c" : "#0d9488";
    g.lineWidth = Math.max(2, tile / 5);
    g.lineJoin = "round";
    g.beginPath();
    let pen = false;
    for (let j = 0; j <= now.i; j++) {
      if (s[j][0] < from) continue;
      const jumped = j > 0 && Math.hypot(s[j][1] - s[j - 1][1], s[j][2] - s[j - 1][2]) > 1.5; // respawn
      if (pen && !jumped) g.lineTo(s[j][1] * tile, s[j][2] * tile);
      else g.moveTo(s[j][1] * tile, s[j][2] * tile);
      pen = true;
    }
    if (pen) g.lineTo(now.x * tile, now.z * tile);
    g.stroke();
  } else {
    for (let j = 0; j <= now.i; j += 2) {
      if (s[j][0] < from) continue;
      const age = (now.i - j) / Math.max(1, now.i);
      g.fillStyle = `rgba(234, 88, 12, ${0.15 + 0.6 * (1 - age)})`;
      g.fillRect(Math.round(s[j][1] * tile) - dot / 2, Math.round(s[j][2] * tile) - dot / 2, dot, dot);
    }
  }

  // crate
  const cx = Math.round((now.cx - 0.5) * tile);
  const cz = Math.round((now.cz - 0.5) * tile);
  g.fillStyle = run.variant === "A" ? "#d6ccbb" : "#b58553";
  g.fillRect(cx, cz, tile, tile);
  g.strokeStyle = run.variant === "A" ? "#bdb19c" : "#6f4a2a";
  g.lineWidth = Math.max(1.5, 3 * k);
  g.strokeRect(cx + 2 * k, cz + 2 * k, tile - 4 * k, tile - 4 * k);

  // player
  const px = Math.round(now.x * tile);
  const pz = Math.round(now.z * tile);
  const ps = Math.max(6, Math.round(16 * k));
  g.fillStyle = "#3b2a3a";
  g.fillRect(px - ps / 2, pz - ps / 2, ps, ps);
  g.fillStyle = now.y > 0.3 ? "#ffd1e4" : "#f4a7c8";
  g.fillRect(px - ps / 2 + 2, pz - ps / 2 + 2, ps - 4, ps - 4);

  // Key points so far: a downward triangle whose tip is on the spot (drawn over the crate and player)
  const pw = Math.max(18, Math.round(23 * k)); // a floor so they still read on the small wall maps
  const ph = Math.max(19, Math.round(24 * k));
  (run.analysis?.badges ?? [])
    .filter((b) => b.t0 <= t && b.t0 >= from - 1)
    .forEach((b, n) => {
      const bx = Math.round(b.x * tile);
      const bz = Math.round(b.z * tile);
      g.beginPath();
      g.moveTo(bx, bz);
      g.lineTo(bx - pw / 2, bz - ph);
      g.lineTo(bx + pw / 2, bz - ph);
      g.closePath();
      g.fillStyle = FRICTION.includes(b.type) ? "#ea580c" : "#0d9488";
      g.strokeStyle = "#ffffff";
      g.lineWidth = Math.max(1, 1.5 * k);
      g.fill();
      g.stroke();
      if (opts.labels) {
        g.fillStyle = "#ffffff";
        g.font = "bold 11px ui-monospace, monospace";
        g.textAlign = "center";
        g.fillText(String(n + 1), bx, bz - ph + 11);
        g.textAlign = "start";
      }
    });

  // tracking box + active badge
  const active = activeBadge(run, t);
  const friction = active && FRICTION.includes(active.type);
  const color = !active ? "#334155" : friction ? "#ea580c" : "#0d9488";
  const half = 1.5 * tile;
  g.setLineDash([Math.max(3, 6 * k), Math.max(2, 4 * k)]);
  g.lineWidth = Math.max(1.5, 2.5 * k);
  g.strokeStyle = color;
  g.strokeRect(px - half, pz - half, half * 2, half * 2);
  g.setLineDash([]);
  if (opts.labels) {
    const label = active ? active.type : "TRACKING";
    g.font = "bold 11px ui-monospace, monospace";
    const lw = g.measureText(label).width + 10;
    const lx = Math.min(Math.max(px - half, 0), W - lw);
    const lz = pz - half - 18 < 0 ? pz + half + 2 : pz - half - 18;
    g.fillStyle = color;
    g.fillRect(lx, lz, lw, 16);
    g.fillStyle = "#ffffff";
    g.fillText(label, lx + 5, lz + 12);
  }
  return active;
}

export const runEnd = (run: Pick<PlayRun, "samples">) => (run.samples.length ? run.samples[run.samples.length - 1][0] : 0);
