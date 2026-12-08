// The one level, described once. The 3D game, the simulator and the pixel
// monitor all read this file, so the 3D world and the top-down map always match.
//
//   x: 0 ........ 12 | gap | 15 ...... 19.5
//   plaza (crate, plate)  bridge   island (dais + star)

import type { Variant } from "./types";

export const WORLD_W = 20;
export const WORLD_D = 14;
export const PLAYER_R = 0.3;
export const STEP_UP = 0.3; // higher edges need a jump

export const SPAWN = { x: 5, z: 12, yaw: 0 }; // yaw 0 looks toward -z (the far wall)
export const CRATE_START = { x: 2.5, z: 3.5 };
export const PLATE = { x: 9.5, z: 7.5 };
export const STAR = { x: 17.75, z: 7, y: 1.5 };

export const PLAZA = { x0: 0, x1: 12, z0: 0, z1: 14 };
export const ISLAND = { x0: 15, x1: 19.5, z0: 3, z1: 11 };
export const BRIDGE = { x0: 12, x1: 15, z0: 6.5, z1: 8.5 };
export const BRIDGE_DOWN_Y = -4;
export const DAIS = { x0: 16.5, x1: 19, z0: 5.5, z1: 8.5, top: 0.6 };
export const RAMP = { x0: 15.5, x1: 16.5, z0: 6.25, z1: 7.75 }; // variant B only

export interface Box {
  x0: number;
  x1: number;
  z0: number;
  z1: number;
  top: number;
  kind: "pillar" | "decor" | "dais";
}

const box = (cx: number, cz: number, size: number, top: number, kind: Box["kind"]): Box => ({
  x0: cx - size / 2,
  x1: cx + size / 2,
  z0: cz - size / 2,
  z1: cz + size / 2,
  top,
  kind,
});

// Stone blocks that look like the crate in variant A (that is the point of A).
export const DECOR: Box[] = [
  box(4.5, 1.5, 1, 1, "decor"),
  box(1.5, 10.5, 1, 1, "decor"),
  box(7.5, 11.5, 1, 1, "decor"),
  box(10.5, 4.5, 1, 1, "decor"),
];

export const PILLARS: Box[] = [box(11.3, 1.2, 0.7, 3, "pillar"), box(11.3, 12.8, 0.7, 3, "pillar"), box(6.5, 0.6, 0.7, 3, "pillar")];

export const SOLIDS: Box[] = [...DECOR, ...PILLARS, { ...DAIS, kind: "dais" }];

export const NODE_TARGET_MS = { discovery: 8000, affordance: 3000, mechanics: 25000, progression: 8000 } as const;

const inRect = (x: number, z: number, r: { x0: number; x1: number; z0: number; z1: number }) =>
  x >= r.x0 && x <= r.x1 && z >= r.z0 && z <= r.z1;

/** Floor height under (x, z), ignoring solids. null = the gap (you fall). */
export function floorAt(x: number, z: number, variant: Variant, bridgeY: number): number | null {
  if (inRect(x, z, PLAZA)) return 0;
  if (inRect(x, z, BRIDGE) && bridgeY > BRIDGE_DOWN_Y + 0.1) return bridgeY;
  if (variant === "B" && inRect(x, z, RAMP)) return (DAIS.top * (x - RAMP.x0)) / (RAMP.x1 - RAMP.x0);
  if (inRect(x, z, ISLAND)) return 0;
  return null;
}

export const dist = (ax: number, az: number, bx: number, bz: number) => Math.hypot(ax - bx, az - bz);

/** Roughly the shortest sensible route, used for the path redundancy index. */
export const IDEAL_PATH =
  dist(SPAWN.x, SPAWN.z, CRATE_START.x, CRATE_START.z - 1) +
  Math.abs(PLATE.x - CRATE_START.x) +
  Math.abs(PLATE.z - CRATE_START.z) +
  2 +
  dist(PLATE.x, PLATE.z, BRIDGE.x0, 7.5) +
  dist(BRIDGE.x0, 7.5, STAR.x, STAR.z);

export type TileKind = "floor" | "void" | "bridge" | "island" | "dais" | "ramp" | "pillar" | "decor" | "plate";

/** What to draw at the tile containing (x, z) on the pixel map. */
export function tileKind(x: number, z: number, variant: Variant, bridgeUp: boolean): TileKind {
  for (const p of PILLARS) if (inRect(x, z, p)) return "pillar";
  for (const d of DECOR) if (inRect(x, z, d)) return "decor";
  if (Math.floor(x) === Math.floor(PLATE.x) && Math.floor(z) === Math.floor(PLATE.z)) return "plate";
  if (inRect(x, z, PLAZA)) return "floor";
  if (inRect(x, z, BRIDGE)) return bridgeUp ? "bridge" : "void";
  if (variant === "B" && inRect(x, z, RAMP)) return "ramp";
  if (inRect(x, z, DAIS)) return "dais";
  if (inRect(x, z, ISLAND)) return "island";
  return "void";
}
